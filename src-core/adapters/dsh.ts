import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type { AdapterApplyContext, PluginAdapter } from '../adapter';
import { estimateOnDemandStub, estimateTextTokens, estimateToolTokens, hydratePluginTokens, toolSpecFromSeed } from '../token';
import type {
  AdapterCapabilities,
  AdapterInfo,
  AdapterSnapshot,
  ApplyOperationResult,
  ApplyResult,
  PluginCategory,
  PluginMode,
  PluginNode,
  StageOperation,
  ToolSpec,
} from '../types';

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface DshAdapterOptions {
  /** Live Cordis context supplied by the Gravity Host plugin. */
  ctx: any;
  contextWindow?: number;
  profileDir?: string;
  installDir?: string;
  dataDir?: string;
  /** DSH_HOME override; mainly useful for tests and isolated profiles. */
  homeDir?: string;
  dshVersion?: string;
  selfPackageName?: string;
}

interface AnyBundle {
  name: string;
  version?: string;
  description?: string;
  meta?: any;
  enabled: boolean;
  installed: boolean;
  official: boolean;
  optional?: boolean;
  availability?: string;
  rows?: Array<{ rowId?: string; moduleName?: string; entryId?: string }>;
  source?: string;
}

interface RawSection {
  name: string;
  text: string;
  order?: number;
  retire?: boolean;
}

const TOOL_NAME_HINTS: Array<[RegExp, string[]]> = [
  [/dsh-tool-bash/, ['bash']],
  [/dsh-tool-pwsh/, ['pwsh']],
  [/dsh-tool-fs-search/, ['glob', 'grep']],
  [/dsh-tool-fs(?:$|\/)/, ['read', 'write', 'edit', 'apply_patch']],
  [/dsh-tool-jobs/, ['job_list', 'job_output', 'job_kill']],
  [/dsh-tool-web/, ['web_search', 'web_fetch']],
  [/dsh-tool-skill/, ['skill']],
  [/dsh-tool-goal/, ['create_goal', 'get_goal', 'update_goal']],
  [/dsh-tool-agent-team/, ['agent_teams_status', 'agent_teams_create', 'agent_teams_approve', 'agent_teams_edit_plan', 'agent_teams_add_member', 'agent_teams_remove_member', 'agent_teams_create_task', 'agent_teams_reassign_task', 'agent_teams_claim_task', 'agent_teams_update_task', 'agent_teams_amend_task', 'agent_teams_send_message', 'agent_teams_resume', 'agent_teams_delete']],
  [/dsh-tool-subagent-control/, ['send_message', 'list_agents', 'list_subagent_models']],
  [/dsh-tool-subagent(?:$|\/)/, ['subagent', 'subagent_fork']],
  [/dsh-tool-schedule/, ['schedule_create', 'schedule_list', 'schedule_view', 'schedule_edit']],
  [/dsh-tool-ask-user/, ['ask_user_question']],
  [/dsh-tool-todo/, ['todo_write']],
  [/dsh-tool-workflow/, ['workflow']],
  [/dsh-tool-ralph/, ['ralph']],
  [/dsh-tool-present/, ['present']],
  [/dsh-tool-lsp/, ['lsp']],
  [/dsh-tool-document/, ['document_render', 'document_convert', 'document_recalculate']],
  [/dsh-tool-session-query/, ['session_search', 'session_trace', 'session_event_search', 'session_event_trace', 'session_event_read']],
  [/dsh-tool-session-list/, ['session_list']],
  [/dsh-tool-terminal/, ['terminal_open', 'terminal_send', 'terminal_read', 'terminal_signal', 'terminal_list', 'terminal_close']],
  [/dsh-tool-cordis/, ['cordis_inspect']],
  [/dsh-tool-exec-host/, ['exec_host_list', 'exec_host_select']],
  [/dsh-tool-pwsh-persistent/, ['pwsh_open', 'pwsh_send', 'pwsh_read', 'pwsh_signal', 'pwsh_close']],
  [/dsh-tool-bash-persistent/, ['bash_open', 'bash_send', 'bash_read', 'bash_signal', 'bash_close']],
  [/dsh-plugin-manager\/tools/, ['plugin_manager', 'plugin_market']],
  [/dsh-tool-workspace-dependencies/, ['load_workspace_dependencies']],
  [/dsh-tool-pwsh/, ['pwsh']],
];

function resolveText(value: any): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (value && typeof value === 'object') {
    for (const key of ['zh-CN', 'zh', 'zh-Hans', 'en', 'en-US', 'default']) {
      const candidate = value[key];
      if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
    }
    for (const candidate of Object.values(value)) {
      if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
    }
  }
  return undefined;
}

function prettyName(packageName: string, index = 0): string {
  const base = packageName.split('/').pop() ?? packageName;
  if (packageName.startsWith('@deepseek-ai/dsh-tool-')) {
    const rest = packageName.slice('@deepseek-ai/dsh-tool-'.length);
    const labels: Record<string, string> = {
      bash: 'Bash', pwsh: 'PowerShell', fs: 'Filesystem', 'fs-search': 'File Search', web: 'Web', skill: 'Skills',
      jobs: 'Background Jobs', goal: 'Goal', 'agent-team': 'Agent Teams', subagent: 'Subagent', schedule: 'Schedule',
      'ask-user': 'Ask User', todo: 'Planning', workflow: 'Workflow', ralph: 'Ralph Loop', present: 'Deliverables',
      lsp: 'Language Server', terminal: 'Terminal Panel', 'session-query': 'Session Query', 'session-list': 'Session List',
      'terminal-panel': 'Terminal Panel', 'exec-host': 'Execution Host', cordis: 'Cordis Inspect', document: 'Office',
    };
    if (labels[rest]) return labels[rest];
  }
  const clean = base.replace(/^dsh[-_]?/, '').replace(/[-_]+/g, ' ').trim();
  if (!clean) return packageName;
  return clean.replace(/\b\w/g, (char) => char.toUpperCase());
}

function inferCategory(text: string): PluginCategory {
  const value = text.toLowerCase();
  if (/(mnem|memory|memory-|knowledge|notebook|session-query|session-search|recall)/.test(value)) return 'memory';
  if (/(web|search|fetch|crawl|research|doc-|document|pdf|skill|read)/.test(value) && /(web|fetch|crawl|research|doc|pdf)/.test(value)) return 'retrieval';
  if (/(browser|cua|computer|vision|image|screenshot|design|figma|bloom|ui-|theme)/.test(value)) return 'vision';
  if (/(mcp|connector|market|feishu|dingtalk|wecom|notion|linear|github|gitlab|external|integration)/.test(value)) return 'mcp';
  if (/(file|fs|bash|pwsh|shell|terminal|patch|code|git|worktree|lsp|forge)/.test(value)) return 'code';
  return 'utility';
}

function packageNameOf(specifier: string): string {
  if (!specifier) return '';
  if (specifier.startsWith('@')) return specifier.split('/').slice(0, 2).join('/');
  return specifier.split('/')[0];
}

function collectSourceFiles(dir: string, budget: { remaining: number; files: string[] }): void {
  if (budget.remaining <= 0) return;
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    if (budget.remaining <= 0) return;
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (/^(lib|dist|src|build|esm|cjs)$/.test(entry.name)) collectSourceFiles(full, budget);
      continue;
    }
    if (!/\.(?:js|mjs|cjs|ts|tsx|jsx)$/.test(entry.name) || /\.d\.ts$/.test(entry.name) || /\.map$/.test(entry.name)) continue;
    try { if (fs.statSync(full).size > 500_000) continue; } catch { continue; }
    budget.files.push(full);
    budget.remaining -= 1;
  }
}

export class DshAdapter implements PluginAdapter {
  readonly kind = 'dsh' as const;
  private readonly ctx: any;
  private readonly profileDir: string;
  private readonly installDir: string;
  private readonly windowOverride?: number;
  private readonly dshVersion?: string;
  private readonly selfPackageName: string;
  private readonly homeDir: string;
  private cachedWindow?: number;
  private pendingNotes: string[] = [];

  constructor(options: DshAdapterOptions) {
    this.ctx = options.ctx;
    this.profileDir = options.profileDir ?? process.env.DSH_PROFILE_DIR ?? path.join(process.env.DSH_HOME ?? path.join(process.env.USERPROFILE ?? process.env.HOME ?? '.', '.dsh'), 'profiles', 'desktop');
    this.installDir = options.installDir ?? process.env.DSH_INSTALL_DIR ?? this.profileDir;
    this.homeDir = options.homeDir ?? process.env.DSH_HOME ?? path.resolve(this.profileDir, '..', '..');
    this.windowOverride = options.contextWindow;
    this.dshVersion = options.dshVersion;
    this.selfPackageName = options.selfPackageName ?? 'gravity-radar';
  }

  capabilities(): AdapterCapabilities {
    return {
      hotReload: true,
      lazyLoad: false,
      toolToggle: false,
      hardConflict: false,
      exactAttribution: false,
      writesProfile: true,
    };
  }

  private getService(name: string): any {
    try { return this.ctx?.get?.(name) ?? this.ctx?.[name]; } catch { return undefined; }
  }

  /**
   * pluginManager mutations acquire the HMR transaction queue. When our
   * HTTP/WebSocket server is hosted inside the DSH process, its handlers may
   * inherit the AsyncLocalStorage context of the HMR transaction that mounted
   * this plugin; calling setBundleEnabled there is rejected as a nested
   * transaction. Exit that inherited context for the actual manager call.
   * The field is thread-scoped HMR state (TypeScript-private, feature-checked),
   * and the plain call remains as the fallback if DSH changes its internals.
   */
  private async setBundleOutsideTransaction(manager: any, name: string, enabled: boolean): Promise<any> {
    const hmr = this.getService('hmr');
    const executing = hmr?.executing;
    if (executing && typeof executing.exit === 'function') {
      return await executing.exit(() => manager.setBundleEnabled(name, enabled));
    }
    return await manager.setBundleEnabled(name, enabled);
  }

  private buildInfo(notes: string[]): AdapterInfo {
    const hasHmr = Boolean(this.getService('hmr'));
    const caps = this.capabilities();
    return {
      kind: 'dsh',
      label: 'DSH · 实时星域',
      degraded: true,
      capabilities: { ...caps, hotReload: hasHmr },
      notes,
      profileDir: this.profileDir,
      ...(this.dshVersion ? { dshVersion: this.dshVersion } : {}),
    };
  }

  private async resolveContextWindow(notes: string[]): Promise<number> {
    if (this.windowOverride && this.windowOverride > 0) return this.windowOverride;
    if (this.cachedWindow) return this.cachedWindow;
    const tokenMeter = this.getService('tokenMeter');
    const agents = this.getService('agents');
    try {
      const list = agents?.list?.() ?? [];
      for (const agent of list) {
        const session = agent?.session ?? agent;
        const pressure = tokenMeter?.contextPressure?.(session);
        if (pressure?.contextWindow && Number.isFinite(pressure.contextWindow)) {
          this.cachedWindow = pressure.contextWindow;
          return pressure.contextWindow;
        }
      }
    } catch { /* fall through */ }
    try {
      const llm = this.getService('llm');
      if (llm?.resolveModelInfo) {
        const info = await llm.resolveModelInfo();
        const context = info?.context ?? info?.contextWindow ?? info?.model?.context;
        if (typeof context === 'number' && context > 0) {
          this.cachedWindow = context;
          return context;
        }
      }
    } catch { /* fall through */ }
    notes.push('未能从当前会话/模型路由解析上下文窗口，暂按 128,000 tokens 估算。');
    return 128_000;
  }

  private resolvePackageDir(moduleName: string): string | undefined {
    const pkgName = packageNameOf(moduleName);
    if (!pkgName) return undefined;
    for (const anchor of [this.profileDir, this.installDir]) {
      try {
        const req = createRequire(path.join(anchor, '__gravity_resolve__.cjs'));
        const manifest = req.resolve(`${pkgName}/package.json`);
        return path.dirname(manifest);
      } catch { /* try next */ }
    }
    for (const root of [path.join(this.profileDir, 'node_modules'), path.join(this.installDir, 'node_modules')]) {
      const candidate = path.join(root, ...pkgName.split('/'));
      if (fs.existsSync(path.join(candidate, 'package.json'))) return candidate;
    }
    return undefined;
  }

  /** Infer which bundle owns each visible tool. Live registries expose no provenance, so this is best-effort. */
  private inferToolOwners(bundles: AnyBundle[], toolNames: string[]): Map<string, string> {
    const owners = new Map<string, string>();
    const remaining = new Set(toolNames);
    const rowOwners: Array<{ bundle: AnyBundle; moduleName: string }> = [];
    for (const bundle of bundles) {
      for (const row of bundle.rows ?? []) {
        if (row.moduleName) rowOwners.push({ bundle, moduleName: row.moduleName });
      }
    }
    // 1) Known first-party module → tool hints.
    for (const { bundle, moduleName } of rowOwners) {
      for (const [pattern, names] of TOOL_NAME_HINTS) {
        if (!pattern.test(moduleName)) continue;
        for (const name of names) {
          if (remaining.has(name) && !owners.has(name)) {
            owners.set(name, bundle.name);
            remaining.delete(name);
          }
        }
      }
    }
    // 2) Exact-name search in package sources for third-party or unknown tools.
    if (remaining.size > 0) {
      const regexes = new Map<string, RegExp>();
      for (const name of remaining) regexes.set(name, new RegExp(`['"\`]${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"\`]`));
      const seenPackages = new Set<string>();
      for (const { bundle, moduleName } of rowOwners) {
        if (remaining.size === 0) break;
        const pkgName = packageNameOf(moduleName);
        if (!pkgName || seenPackages.has(pkgName)) continue;
        seenPackages.add(pkgName);
        const dir = this.resolvePackageDir(moduleName);
        if (!dir) continue;
        const budget = { remaining: 36, files: [] as string[] };
        collectSourceFiles(dir, budget);
        if (budget.files.length === 0) {
          try {
            const main = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).main;
            if (typeof main === 'string') {
              const candidate = path.join(dir, main);
              if (fs.existsSync(candidate) && fs.statSync(candidate).size <= 500_000) budget.files.push(candidate);
            }
          } catch { /* ignore */ }
        }
        for (const file of budget.files) {
          if (remaining.size === 0) break;
          let text = '';
          try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }
          for (const name of [...remaining]) {
            const regex = regexes.get(name);
            if (regex?.test(text) && !owners.has(name)) {
              owners.set(name, bundle.name);
              remaining.delete(name);
            }
          }
        }
      }
    }
    // 3) Fallback: package slug token appearing in tool name.
    for (const name of [...remaining]) {
      for (const bundle of bundles) {
        const base = bundle.name.split('/').pop()?.replace(/^dsh[-_]?/, '').replace(/[-_]?(plugin|tool)$/i, '');
        if (!base || base.length < 3) continue;
        const slug = base.replace(/[-_]+/g, '');
        if (slug.length >= 4 && name.toLowerCase().replace(/[-_]+/g, '').includes(slug.toLowerCase())) {
          owners.set(name, bundle.name);
          remaining.delete(name);
          break;
        }
      }
    }
    return owners;
  }

  private buildNodesFromAssembly(bundles: AnyBundle[], assembly: any, notes: string[]): PluginNode[] {
    const rawTools: any[] = Array.isArray(assembly?.tools) ? assembly.tools : [];
    const rawSections: RawSection[] = Array.isArray(assembly?.sections) ? assembly.sections.filter((section: RawSection) => !section.retire) : [];
    const rawContexts: RawSection[] = Array.isArray(assembly?.contexts) ? assembly.contexts : [];
    const toolNames = rawTools.map((tool) => tool.name);
    const toolOwners = this.inferToolOwners(bundles, toolNames);

    const toolsByBundle = new Map<string, ToolSpec[]>();
    const rulesByBundle = new Map<string, string[]>();
    const unownedTools: ToolSpec[] = [];
    const ownedByName = new Map<string, string>();

    for (const tool of rawTools) {
      const spec = toolSpecFromSeed({
        name: tool.name,
        description: tool.description ?? '',
        parameters: tool.parameters ?? { type: 'object', properties: {} },
        enabled: true,
        deferred: tool.deferLoading === true,
      });
      const owner = toolOwners.get(tool.name);
      if (owner) {
        if (!ownedByName.has(tool.name)) {
          ownedByName.set(tool.name, owner);
          if (!toolsByBundle.has(owner)) toolsByBundle.set(owner, []);
          toolsByBundle.get(owner)!.push(spec);
        }
      } else {
        unownedTools.push(spec);
      }
    }

    const unownedSections: RawSection[] = [];
    const unownedRules: string[] = [];
    for (const section of rawSections) {
      if (!section.text || !section.text.trim()) continue;
      const match = /^tool:(.+)$/.exec(section.name ?? '');
      if (match) {
        const owner = ownedByName.get(match[1]);
        if (owner) {
          if (!rulesByBundle.has(owner)) rulesByBundle.set(owner, []);
          rulesByBundle.get(owner)!.push(section.text.trim());
        } else {
          unownedRules.push(section.text.trim());
        }
      } else {
        unownedSections.push(section);
      }
    }
    for (const context of rawContexts) {
      if (context.text && context.text.trim()) unownedRules.push(context.text.trim());
    }

    const nodes: PluginNode[] = [];
    for (const bundle of bundles) {
      if (bundle.name === this.selfPackageName) continue;
      const title = resolveText(bundle.meta?.title) ?? prettyName(bundle.name);
      const desc = resolveText(bundle.meta?.description) ?? bundle.description ?? '';
      const tools = toolsByBundle.get(bundle.name) ?? [];
      const rules = rulesByBundle.get(bundle.name) ?? [];
      const mode: PluginMode = bundle.enabled ? 'core' : 'dormant';
      const totalPreview = tools.reduce((sum, tool) => sum + tool.tokens, 0) + rules.reduce((sum, rule) => sum + estimateTextTokens(rule), 0);
      const includeDormant = !bundle.enabled && Boolean(bundle.rows?.length) && (bundle.availability === 'profile' || bundle.installed);
      if (totalPreview === 0 && !includeDormant) continue;
      const category = inferCategory(`${bundle.name} ${desc} ${(bundle.rows ?? []).map((row) => row.moduleName ?? '').join(' ')}`);
      const nodeSeed = {
        id: `bundle:${bundle.name}`,
        name: title,
        version: bundle.version ?? '0.0.0',
        category,
        description: desc.replace(/\s+/g, ' ').trim().slice(0, 260) || 'DeepSeek Harness 插件',
        enabled: bundle.enabled,
        mode,
        tools,
        triggers: [],
        rules,
        systemPrompt: '',
        intercepts: [],
        incompatibleWith: [],
        source: 'dsh' as const,
        packageName: bundle.name,
        rowCount: bundle.rows?.length ?? 0,
        attribution: tools.length || rules.length ? 'inferred' as const : 'exact' as const,
        notes: [] as string[],
      };
      const onDemandTokens = estimateOnDemandStub(nodeSeed);
      nodes.push(hydratePluginTokens({ ...nodeSeed, tokenParts: { system: 0, tools: 0, rules: 0, total: 0 }, totalTokens: 0, injectedTokens: 0, onDemandTokens }));
    }

    const coreSystem = unownedSections
      .map((section) => (section.text ?? '').trim())
      .filter(Boolean)
      .join('\n\n');
    const coreRules = unownedRules.filter(Boolean);
    const coreTokens = unownedTools.reduce((sum, tool) => sum + tool.tokens, 0)
      + estimateTextTokens(coreSystem)
      + coreRules.reduce((sum, rule) => sum + estimateTextTokens(rule), 0);
    if (coreTokens > 0) {
      const coreSeed = {
        id: 'core:unattributed',
        name: 'DSH Core',
        version: this.dshVersion ?? 'live',
        category: 'utility' as PluginCategory,
        description: 'DSH 内核提示词、运行时上下文，以及未能归属到具体 bundle 的工具与指引。归属为推断结果。',
        enabled: true,
        mode: 'core' as PluginMode,
        tools: unownedTools,
        triggers: [],
        rules: coreRules,
        systemPrompt: coreSystem,
        intercepts: [],
        incompatibleWith: [],
        source: 'dsh' as const,
        packageName: '@deepseek-ai/dsh',
        rowCount: 0,
        attribution: 'inferred' as const,
        notes: ['此节点汇总公共 API 未提供 owner 归属的上下文，不代表单个插件。'],
      };
      const onDemandTokens = estimateOnDemandStub(coreSeed);
      nodes.push(hydratePluginTokens({ ...coreSeed, tokenParts: { system: 0, tools: 0, rules: 0, total: 0 }, totalTokens: 0, injectedTokens: 0, onDemandTokens }));
    }

    const ownedCount = rawTools.length - unownedTools.length;
    notes.push(`工具归属：${ownedCount}/${rawTools.length} 个为源码/命名推断，其余进入 DSH Core；Prompt 分节除 tool:* 外无可归属字段。`);
    notes.push('真实模式不提供单工具开关与插件级按需加载；硬冲突以注册表实际错误为准，弧线主要展示语义重叠。');
    return nodes;
  }

  async snapshot(): Promise<AdapterSnapshot> {
    const notes: string[] = [];
    const manager = this.getService('pluginManager');
    if (!manager?.listBundles || !manager?.listPlugins) {
      throw new Error('pluginManager 服务不可用：Gravity 需要在运行中的 DSH profile 内启动。');
    }
    const bundles = (await manager.listBundles()) as AnyBundle[];
    const relevant = bundles.filter((bundle) => bundle.name !== this.selfPackageName && (bundle.installed || bundle.enabled));
    let assembly: any = undefined;
    const systemPrompt = this.getService('systemPrompt');
    if (systemPrompt?.assemble) {
      try {
        assembly = await systemPrompt.assemble({});
      } catch (error) {
        notes.push(`System Prompt 装配暂不可用：${(error as Error).message}`);
      }
    } else {
      notes.push('systemPrompt 服务不可用，无法读取实时提示词装配结果。');
    }
    if (!assembly) {
      const tools = this.getService('tools');
      try { assembly = { sections: [], contexts: [], tools: tools?.getAll?.() ?? [] }; } catch { assembly = { sections: [], contexts: [], tools: [] }; }
    }
    const contextWindow = await this.resolveContextWindow(notes);
    const plugins = this.buildNodesFromAssembly(relevant, assembly, notes);
    const rawPrompt = Array.isArray(assembly.sections)
      ? assembly.sections.filter((section: RawSection) => !section.retire && section.text).map((section: RawSection) => `<!-- ${section.name} -->\n${section.text}`).join('\n\n')
      : '';
    if (this.pendingNotes.length) notes.push(...this.pendingNotes);
    this.pendingNotes = [];
    return {
      plugins,
      contextWindow,
      info: this.buildInfo(notes),
      rawPrompt,
      rawTools: Array.isArray(assembly.tools)
        ? assembly.tools.map((tool: any) => ({
          name: tool.name,
          description: tool.description ?? '',
          parameters: tool.parameters ?? {},
          ...(tool.deferLoading === true ? { deferLoading: true as const } : {}),
        }))
        : [],
    };
  }

  private backupProfileFiles(backupDir?: string): string | undefined {
    if (!backupDir) return undefined;
    fs.mkdirSync(backupDir, { recursive: true });
    const files = ['package.json', 'cordis.patch.yml', 'pnpm-lock.yaml'];
    const copied: Array<{ source: string; target: string }> = [];
    for (const file of files) {
      const source = path.join(this.profileDir, file);
      if (!fs.existsSync(source)) continue;
      const target = path.join(backupDir, `profile-${file}`);
      fs.copyFileSync(source, target);
      copied.push({ source, target });
    }
    const home = this.homeDir;
    for (const [label, name] of [['home-cordis.patch.yml', 'cordis.patch.yml'], ['home-package.json', 'package.json']] as const) {
      const source = path.join(home, name);
      if (!fs.existsSync(source)) continue;
      try {
        const target = path.join(backupDir, label);
        fs.copyFileSync(source, target);
        copied.push({ source, target });
      } catch { /* home files are optional */ }
    }
    fs.writeFileSync(path.join(backupDir, 'backup-manifest.json'), JSON.stringify({
      kind: 'dsh-profile',
      createdAt: new Date().toISOString(),
      profileDir: this.profileDir,
      files: copied.map(({ source, target }) => ({ source, target: path.basename(target) })),
      note: '凭据文件不在备份范围内。回滚优先通过 pluginManager 执行反向操作，此备份用于审计与恢复。',
    }, null, 2), 'utf8');
    return backupDir;
  }

  async apply(operations: StageOperation[], context: AdapterApplyContext): Promise<ApplyResult> {
    const manager = this.getService('pluginManager');
    if (!manager?.setBundleEnabled || !manager?.listBundles) {
      return { application: 'failed', operations: operations.map((op) => ({ pluginId: op.pluginId, ok: false, application: 'failed', detail: 'pluginManager-unavailable' })), summary: 'pluginManager 服务不可用，未写入任何配置。', pendingRestart: 0 };
    }
    const bundles = (await manager.listBundles()) as AnyBundle[];
    const results: ApplyOperationResult[] = [];
    let appliedAny = false;
    let pendingRestart = 0;
    let failedAny = false;
    this.backupProfileFiles(context.backupDir);
    for (const op of operations) {
      const bundleName = op.pluginId.startsWith('bundle:') ? op.pluginId.slice('bundle:'.length) : op.pluginId;
      const bundle = bundles.find((item) => item.name === bundleName);
      if (!bundle) {
        failedAny = true;
        results.push({ pluginId: op.pluginId, ok: false, application: 'failed', detail: '当前 profile 中找不到该 bundle' });
        continue;
      }
      if (op.mode === 'ondemand') {
        failedAny = true;
        results.push({ pluginId: op.pluginId, ok: false, application: 'failed', detail: 'DSH 0.3.0-rc.3 没有插件级按需加载接口' });
        continue;
      }
      if (op.tools && Object.keys(op.tools).length > 0) {
        failedAny = true;
        results.push({ pluginId: op.pluginId, ok: false, application: 'failed', detail: 'DSH 公共接口不支持对第三方工具逐个启停' });
        continue;
      }
      const wantEnabled = op.mode === 'dormant' ? false : op.mode === 'core' ? true : bundle.enabled;
      if (bundle.official) {
        // Toggling shipped bundles is allowed by the manager (except protected management rows); let the manager decide.
      }
      if (wantEnabled === bundle.enabled) {
        results.push({ pluginId: op.pluginId, ok: true, application: 'skipped', detail: '状态未改变' });
        continue;
      }
      try {
        const change = await this.setBundleOutsideTransaction(manager, bundleName, wantEnabled);
        if (change.application === 'applied') {
          appliedAny = true;
          results.push({ pluginId: op.pluginId, ok: true, application: 'applied' });
        } else if (change.application === 'restart-required') {
          appliedAny = true;
          pendingRestart += 1;
          results.push({ pluginId: op.pluginId, ok: true, application: 'restart-required', detail: change.restartReason ?? 'restart-required' });
        } else {
          failedAny = true;
          const detail = change.error?.diagnostic ?? change.error?.code ?? change.application;
          results.push({ pluginId: op.pluginId, ok: false, application: 'failed', detail: String(detail) });
        }
      } catch (error) {
        failedAny = true;
        results.push({ pluginId: op.pluginId, ok: false, application: 'failed', detail: (error as Error).message });
      }
    }
    let application: ApplyResult['application'];
    if (failedAny && appliedAny) application = 'partial';
    else if (failedAny) application = 'failed';
    else if (pendingRestart > 0) application = 'restart-required';
    else application = 'applied';
    const summary = application === 'applied'
      ? `已通过 pluginManager 应用 ${results.filter((row) => row.application === 'applied').length} 项变更；配置写入由 DSH 加锁并原子提交。`
      : application === 'restart-required'
        ? `变更已保存，其中 ${pendingRestart} 项需要重启 DSH 后生效（当前运行态尚未改变）。`
        : application === 'partial'
          ? `部分生效：${results.filter((row) => row.ok).length}/${results.length} 项成功，失败项保持原状态。`
          : '变更未生效：请查看失败原因，未改动其他插件。';
    return { application, operations: results, summary, pendingRestart, backupDir: context.backupDir };
  }

  async rollback(previous: StageOperation[], context: AdapterApplyContext): Promise<ApplyResult> {
    return this.apply(previous, context);
  }

  async close(): Promise<void> {
    // Adapter itself owns no resources; the host plugin stops the HTTP server.
  }
}
