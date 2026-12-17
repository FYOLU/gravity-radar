import fs from 'node:fs';
import path from 'node:path';
import type { PluginAdapter } from './adapter';
import { analyzeConflicts } from './conflicts';
import { computeSuggestions } from './suggestions';
import { hydratePluginTokens } from './token';
import type {
  AdapterSnapshot,
  ApplyResult,
  GravityState,
  JournalRecord,
  PluginMode,
  PluginNode,
  StageOperation,
  StagedChange,
  Suggestion,
} from './types';
import { healthOf } from './types';

interface PluginOverride {
  mode?: PluginMode;
  tools?: Record<string, boolean>;
}

export interface GravityEngineOptions {
  adapter: PluginAdapter;
  /** Directory holding journals (and usually backups in a backup/ child). */
  dataDir: string;
  backupDir?: string;
}

export class GravityError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'GravityError';
    this.code = code;
  }
}

const VALID_MODES: PluginMode[] = ['core', 'ondemand', 'dormant'];

function cloneOverrides(source: Map<string, PluginOverride>): Map<string, PluginOverride> {
  const next = new Map<string, PluginOverride>();
  for (const [id, override] of source) {
    next.set(id, {
      ...(override.mode !== undefined ? { mode: override.mode } : {}),
      ...(override.tools ? { tools: { ...override.tools } } : {}),
    });
  }
  return next;
}

function overrideIsEmpty(override: PluginOverride | undefined): boolean {
  if (!override) return true;
  return override.mode === undefined && (!override.tools || Object.keys(override.tools).length === 0);
}

function toolEnabled(plugin: PluginNode, name: string): boolean {
  return plugin.tools.find((tool) => tool.name === name)?.enabled ?? false;
}

export class GravityEngine {
  private readonly adapter: PluginAdapter;
  private readonly dataDir: string;
  private readonly backupRoot: string;
  private base!: AdapterSnapshot;
  private overrides = new Map<string, PluginOverride>();
  private highlightIds: string[] = [];
  private journals: JournalRecord[] = [];
  private listeners = new Set<(state: GravityState) => void>();

  constructor(options: GravityEngineOptions) {
    this.adapter = options.adapter;
    this.dataDir = options.dataDir;
    this.backupRoot = options.backupDir ?? path.join(options.dataDir, 'backups');
  }

  async init(): Promise<GravityState> {
    this.base = await this.adapter.snapshot();
    this.loadJournals();
    return this.getState();
  }

  subscribe(listener: (state: GravityState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): GravityState {
    const state = this.getState();
    for (const listener of this.listeners) {
      try { listener(state); } catch { /* a broken subscriber must not break the engine */ }
    }
    return state;
  }

  private journalFile(): string {
    return path.join(this.dataDir, 'journal.json');
  }

  private loadJournals(): void {
    try {
      if (!fs.existsSync(this.journalFile())) return;
      const raw = JSON.parse(fs.readFileSync(this.journalFile(), 'utf8'));
      if (Array.isArray(raw)) this.journals = raw.filter((row) => row && typeof row.id === 'string').slice(-20);
    } catch { this.journals = []; }
  }

  private persistJournals(): void {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      const file = this.journalFile();
      const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.journals.slice(-20), null, 2), 'utf8');
      fs.renameSync(tmp, file);
    } catch { /* journaling is best-effort; never lose the in-memory change result */ }
  }

  private makeBackupDir(prefix = 'apply'): string {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    let candidate = path.join(this.backupRoot, `${stamp}-${prefix}`);
    let suffix = 1;
    while (fs.existsSync(candidate)) {
      candidate = path.join(this.backupRoot, `${stamp}-${prefix}-${suffix}`);
      suffix += 1;
    }
    return candidate;
  }

  private effectivePlugins(): PluginNode[] {
    return this.base.plugins.map((plugin) => {
      const override = this.overrides.get(plugin.id);
      if (!override) return hydratePluginTokens(plugin);
      const tools = override.tools
        ? plugin.tools.map((tool) => ({ ...tool, enabled: override.tools?.[tool.name] ?? tool.enabled }))
        : plugin.tools;
      const mode = override.mode ?? plugin.mode;
      return hydratePluginTokens({
        ...plugin,
        mode,
        enabled: mode !== 'dormant',
        tools,
        tokenParts: { ...plugin.tokenParts },
      });
    });
  }

  /** Compute the staging diff and the operations required to apply it. */
  private stagingProjection(): { staged: StagedChange[]; operations: StageOperation[]; previous: StageOperation[] } {
    const changes: StagedChange[] = [];
    const operations: StageOperation[] = [];
    const previous: StageOperation[] = [];
    const baseById = new Map(this.base.plugins.map((plugin) => [plugin.id, plugin]));
    const effective = this.effectivePlugins();
    for (const plugin of effective) {
      const base = baseById.get(plugin.id);
      if (!base) continue;
      const toolChanges: StagedChange['toolChanges'] = [];
      const toolsForOp: Record<string, boolean> = {};
      const prevTools: Record<string, boolean> = {};
      for (const tool of plugin.tools) {
        const old = toolEnabled(base, tool.name);
        if (old !== tool.enabled) {
          toolChanges.push({ name: tool.name, from: old, to: tool.enabled });
          toolsForOp[tool.name] = tool.enabled;
          prevTools[tool.name] = old;
        }
      }
      const modeChanged = base.mode !== plugin.mode;
      if (!modeChanged && toolChanges.length === 0) continue;
      const deltaTokens = plugin.injectedTokens - base.injectedTokens;
      changes.push({
        pluginId: plugin.id,
        pluginName: plugin.name,
        fromMode: base.mode,
        toMode: plugin.mode,
        deltaTokens,
        toolChanges,
      });
      const op: StageOperation = { pluginId: plugin.id };
      const prev: StageOperation = { pluginId: plugin.id };
      if (modeChanged) { op.mode = plugin.mode; prev.mode = base.mode; }
      if (toolChanges.length) { op.tools = toolsForOp; prev.tools = prevTools; }
      operations.push(op);
      previous.push(prev);
    }
    return { staged: changes, operations, previous };
  }

  private suggestionsForBase(): Suggestion[] {
    const edges = analyzeConflicts(this.base.plugins);
    return computeSuggestions(this.base.plugins, edges, this.base.info.capabilities);
  }

  getState(): GravityState {
    const effective = this.effectivePlugins();
    const conflicts = analyzeConflicts(effective);
    const { staged } = this.stagingProjection();
    const injectedTokens = effective.reduce((sum, plugin) => sum + plugin.injectedTokens, 0);
    const potentialTokens = effective.reduce((sum, plugin) => sum + plugin.totalTokens, 0);
    const baseInjectedTokens = this.base.plugins.reduce((sum, plugin) => sum + plugin.injectedTokens, 0);
    const percent = this.base.contextWindow > 0 ? (injectedTokens / this.base.contextWindow) * 100 : 0;
    const stagedDelta = injectedTokens - baseInjectedTokens;
    const lastChange = this.journals.length ? this.journals[this.journals.length - 1] : null;
    const state: GravityState = {
      info: this.base.info,
      contextWindow: this.base.contextWindow,
      plugins: effective,
      conflicts,
      totals: {
        injectedTokens,
        potentialTokens,
        baseInjectedTokens,
        percent,
        health: healthOf(percent),
        mountedCount: effective.filter((plugin) => plugin.mode !== 'dormant').length,
        totalCount: effective.length,
        conflictCount: conflicts.length,
        hardConflictCount: conflicts.filter((edge) => edge.kind === 'hard').length,
        stagedDelta,
        stagedDeltaPct: baseInjectedTokens > 0 ? (stagedDelta / baseInjectedTokens) * 100 : 0,
      },
      staged,
      stagedCount: staged.length,
      suggestions: this.suggestionsForBase(),
      highlightIds: [...this.highlightIds],
      lastChange,
      updatedAt: new Date().toISOString(),
      ...(this.base.rawPrompt !== undefined ? { rawPrompt: this.base.rawPrompt } : {}),
      ...(this.base.rawTools !== undefined ? { rawTools: this.base.rawTools } : {}),
    };
    return state;
  }

  private validateMode(mode: PluginMode): void {
    if (!VALID_MODES.includes(mode)) throw new GravityError('invalid-mode', `未知的轨道模式：${String(mode)}`);
    if (mode === 'ondemand' && !this.base.info.capabilities.lazyLoad) {
      throw new GravityError('unsupported-lazy', '当前适配器不支持插件级按需加载，未创建演练变更。');
    }
  }

  private stageIntoTarget(target: Map<string, PluginOverride>, op: StageOperation): void {
    const plugin = this.base.plugins.find((row) => row.id === op.pluginId);
    if (!plugin) throw new GravityError('unknown-plugin', `找不到插件：${op.pluginId}`);
    if (op.mode !== undefined) {
      this.validateMode(op.mode);
      const override = target.get(plugin.id) ?? {};
      if (op.mode === plugin.mode) delete override.mode;
      else override.mode = op.mode;
      if (overrideIsEmpty(override)) target.delete(plugin.id);
      else target.set(plugin.id, override);
    }
    if (op.tools && Object.keys(op.tools).length > 0) {
      if (!this.base.info.capabilities.toolToggle) {
        throw new GravityError('unsupported-tool-toggle', '当前适配器不支持单工具开关，未创建演练变更。');
      }
      const override = target.get(plugin.id) ?? {};
      const effectiveMode = override.mode ?? plugin.mode;
      if (effectiveMode === 'dormant') {
        throw new GravityError('plugin-dormant', '休眠中的插件不注入工具；请先挂载到内轨或设为按需加载。');
      }
      const nextTools = { ...(override.tools ?? {}) };
      for (const [toolName, enabled] of Object.entries(op.tools)) {
        const tool = plugin.tools.find((row) => row.name === toolName);
        if (!tool) throw new GravityError('unknown-tool', `插件 ${plugin.name} 没有工具 ${toolName}`);
        if (enabled === tool.enabled) delete nextTools[toolName];
        else nextTools[toolName] = enabled;
      }
      if (Object.keys(nextTools).length > 0) override.tools = nextTools;
      else delete override.tools;
      if (overrideIsEmpty(override)) target.delete(plugin.id);
      else target.set(plugin.id, override);
    }
  }

  stageOperations(operations: StageOperation[]): GravityState {
    const trial = cloneOverrides(this.overrides);
    for (const op of operations) this.stageIntoTarget(trial, op);
    this.overrides = trial;
    return this.emit();
  }

  setMode(pluginId: string, mode: PluginMode): GravityState {
    return this.stageOperations([{ pluginId, mode }]);
  }

  setToolEnabled(pluginId: string, toolName: string, enabled: boolean): GravityState {
    return this.stageOperations([{ pluginId, tools: { [toolName]: enabled } }]);
  }

  stageSlimPlan(): GravityState {
    const suggestions = this.suggestionsForBase();
    if (suggestions.length === 0) throw new GravityError('no-suggestions', '当前没有可执行的减负建议。');
    const trial = cloneOverrides(this.overrides);
    for (const suggestion of suggestions) {
      this.stageIntoTarget(trial, { pluginId: suggestion.pluginId, mode: suggestion.action });
    }
    this.overrides = trial;
    this.highlightIds = suggestions.map((suggestion) => suggestion.pluginId);
    return this.emit();
  }

  resetStage(): GravityState {
    this.overrides.clear();
    this.highlightIds = [];
    return this.emit();
  }

  /** Re-read adapter state (e.g. external plugin changes). Staged sandbox edits survive and re-base. */
  async refresh(): Promise<GravityState> {
    this.base = await this.adapter.snapshot();
    // Drop overrides that no longer refer to installed plugins.
    const valid = new Set(this.base.plugins.map((plugin) => plugin.id));
    for (const id of [...this.overrides.keys()]) if (!valid.has(id)) this.overrides.delete(id);
    return this.emit();
  }

  async applyStage(): Promise<{ state: GravityState; result: ApplyResult }> {
    const { operations, previous } = this.stagingProjection();
    if (operations.length === 0) throw new GravityError('nothing-staged', '当前没有已暂存的变更。');
    const backupDir = this.makeBackupDir('apply');
    const result = await this.adapter.apply(operations, { backupDir });
    result.backupDir = backupDir;
    const appliedSomething = result.application !== 'failed';
    if (appliedSomething) {
      const record: JournalRecord = {
        id: `chg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        appliedAt: new Date().toISOString(),
        backupDir,
        operations,
        previous,
        summary: result.summary,
        application: result.application,
        pendingRestart: result.pendingRestart,
      };
      this.journals.push(record);
      if (this.journals.length > 20) this.journals = this.journals.slice(-20);
      this.persistJournals();
      this.overrides.clear();
      this.highlightIds = [];
      this.base = await this.adapter.snapshot();
    }
    const state = this.emit();
    return { state, result };
  }

  async rollbackLast(): Promise<{ state: GravityState; result: ApplyResult; undone: JournalRecord }> {
    const last = this.journals[this.journals.length - 1];
    if (!last) throw new GravityError('nothing-to-undo', '没有可撤销的已应用变更。');
    const backupDir = this.makeBackupDir('rollback');
    const result = await this.adapter.rollback(last.previous, { backupDir });
    result.backupDir = backupDir;
    let undone = last;
    if (result.application !== 'failed') {
      this.journals.pop();
      this.persistJournals();
      this.overrides.clear();
      this.highlightIds = [];
      this.base = await this.adapter.snapshot();
      undone = { ...last, undone: true };
    }
    const state = this.emit();
    return { state, result, undone };
  }

  async close(): Promise<void> {
    await this.adapter.close?.();
  }
}
