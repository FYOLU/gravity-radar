import fs from 'node:fs';
import path from 'node:path';
import type { AdapterApplyContext, PluginAdapter } from '../adapter';
import { buildMockPlugins } from '../mock-data';
import { hydratePluginTokens } from '../token';
import type {
  AdapterCapabilities,
  AdapterInfo,
  AdapterSnapshot,
  ApplyOperationResult,
  ApplyResult,
  PluginMode,
  PluginNode,
  StageOperation,
} from '../types';

interface PersistedMockState {
  version: 1;
  updatedAt: string;
  contextWindow?: number;
  plugins: Array<{ id: string; mode: PluginMode; tools: Record<string, boolean> }>;
}

export interface MockAdapterOptions {
  stateFile?: string;
  contextWindow?: number;
  reset?: boolean;
}

function buildInfo(contextWindow: number, stateFile?: string): AdapterInfo {
  const capabilities: AdapterCapabilities = {
    hotReload: true,
    lazyLoad: true,
    toolToggle: true,
    hardConflict: true,
    exactAttribution: true,
    writesProfile: false,
  };
  return {
    kind: 'mock',
    label: 'MOCK · 拟真星域',
    degraded: false,
    capabilities,
    notes: [
      '内置 16 个拟真插件样本；System Prompt 与 Tool Schema 均为内置演示数据。',
      '热插拔、按需加载与单工具开关在 Mock 模式下完整可用。',
      '应用变更只写入 Gravity 本地演示状态（原子写入），不会触碰 DSH profile。',
    ],
    ...(stateFile ? {} : { profileDir: undefined }),
  };
  void contextWindow;
}

/** Built-in simulated plugin universe. State changes are persisted atomically in mock-state.json. */
export class MockAdapter implements PluginAdapter {
  readonly kind = 'mock' as const;
  private plugins: PluginNode[];
  private readonly stateFile?: string;
  private readonly baseWindow: number;
  private reset: boolean;

  constructor(options: MockAdapterOptions = {}) {
    this.stateFile = options.stateFile;
    this.baseWindow = options.contextWindow ?? 64_000;
    this.reset = options.reset ?? false;
    this.plugins = buildMockPlugins();
  }

  capabilities(): AdapterCapabilities {
    return {
      hotReload: true,
      lazyLoad: true,
      toolToggle: true,
      hardConflict: true,
      exactAttribution: true,
      writesProfile: false,
    };
  }

  private getContextWindow(): number {
    return this.baseWindow;
  }

  private loadPersisted(): void {
    if (!this.stateFile) return;
    if (this.reset) {
      this.reset = false;
      try { fs.rmSync(this.stateFile, { force: true }); } catch { /* best effort */ }
      return;
    }
    if (!fs.existsSync(this.stateFile)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.stateFile, 'utf8')) as PersistedMockState;
      if (raw.version !== 1 || !Array.isArray(raw.plugins)) return;
      const byId = new Map(raw.plugins.map((row) => [row.id, row]));
      this.plugins = this.plugins.map((plugin) => {
        const row = byId.get(plugin.id);
        if (!row) return plugin;
        return hydratePluginTokens({
          ...plugin,
          mode: row.mode,
          enabled: row.mode !== 'dormant',
          tools: plugin.tools.map((tool) => ({
            ...tool,
            enabled: row.tools[tool.name] ?? tool.enabled,
          })),
        });
      });
    } catch {
      // A corrupt demo state must never prevent the dashboard from starting.
      this.plugins = buildMockPlugins();
    }
  }

  async snapshot(): Promise<AdapterSnapshot> {
    this.loadPersisted();
    const plugins = this.plugins.map((plugin) => hydratePluginTokens(plugin));
    return {
      plugins,
      contextWindow: this.getContextWindow(),
      info: buildInfo(this.baseWindow, this.stateFile),
    };
  }

  private persist(next: PluginNode[], backupDir?: string): void {
    if (!this.stateFile) return;
    const state: PersistedMockState = {
      version: 1,
      updatedAt: new Date().toISOString(),
      contextWindow: this.baseWindow,
      plugins: next.map((plugin) => ({
        id: plugin.id,
        mode: plugin.mode,
        tools: Object.fromEntries(plugin.tools.map((tool) => [tool.name, tool.enabled])),
      })),
    };
    if (backupDir) {
      fs.mkdirSync(backupDir, { recursive: true });
      const source = fs.existsSync(this.stateFile)
        ? fs.readFileSync(this.stateFile, 'utf8')
        : JSON.stringify(state, null, 2);
      fs.writeFileSync(path.join(backupDir, 'mock-state.json'), source, 'utf8');
    }
    fs.mkdirSync(path.dirname(this.stateFile), { recursive: true });
    const tmp = `${this.stateFile}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmp, this.stateFile);
  }

  async apply(operations: StageOperation[], context: AdapterApplyContext): Promise<ApplyResult> {
    const current = this.plugins.map((plugin) => hydratePluginTokens(plugin));
    const byId = new Map(current.map((plugin) => [plugin.id, plugin]));
    const results: ApplyOperationResult[] = [];
    for (const op of operations) {
      const plugin = byId.get(op.pluginId);
      if (!plugin) {
        results.push({ pluginId: op.pluginId, ok: false, application: 'failed', detail: 'unknown-plugin' });
        continue;
      }
      // Validate before mutating anything.
      if (op.mode !== undefined && !['core', 'ondemand', 'dormant'].includes(op.mode)) {
        results.push({ pluginId: op.pluginId, ok: false, application: 'failed', detail: 'invalid-mode' });
        continue;
      }
      results.push({ pluginId: op.pluginId, ok: true, application: 'applied' });
    }
    if (results.some((result) => !result.ok)) {
      return {
        application: 'failed',
        operations: results,
        summary: '演示状态未改变：存在无法识别的插件或模式。',
        pendingRestart: 0,
        backupDir: context.backupDir,
      };
    }
    const next = current.map((plugin) => {
      const op = operations.find((row) => row.pluginId === plugin.id);
      if (!op) return plugin;
      const mode = op.mode ?? plugin.mode;
      const tools = plugin.tools.map((tool) => ({
        ...tool,
        enabled: op.tools?.[tool.name] ?? tool.enabled,
      }));
      return hydratePluginTokens({ ...plugin, mode, enabled: mode !== 'dormant', tools });
    });
    this.persist(next, context.backupDir);
    this.plugins = next;
    return {
      application: 'applied',
      operations: results,
      summary: `已应用 ${operations.length} 项变更，演练状态已原子写入，变更前状态已备份。`,
      pendingRestart: 0,
      backupDir: context.backupDir,
    };
  }

  async rollback(previous: StageOperation[], context: AdapterApplyContext): Promise<ApplyResult> {
    return this.apply(previous, context);
  }

  async close(): Promise<void> {
    // No timers or sockets owned here.
  }
}
