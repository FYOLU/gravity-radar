export type PluginCategory = 'code' | 'retrieval' | 'vision' | 'memory' | 'mcp' | 'utility';

export type PluginMode = 'core' | 'ondemand' | 'dormant';

export type HealthState = 'healthy' | 'elevated' | 'crowded';

export interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  tokens: number;
  enabled: boolean;
  /** Tool is natively marked as deferred by the DSH tool schema. */
  deferred?: boolean;
}

export interface TokenParts {
  system: number;
  tools: number;
  rules: number;
  total: number;
}

export interface PluginNode {
  id: string;
  name: string;
  version: string;
  category: PluginCategory;
  description: string;
  enabled: boolean;
  mode: PluginMode;
  tools: ToolSpec[];
  triggers: string[];
  tokenParts: TokenParts;
  totalTokens: number;
  injectedTokens: number;
  onDemandTokens: number;
  systemPrompt: string;
  rules: string[];
  intercepts: string[];
  incompatibleWith: string[];
  source: 'mock' | 'dsh';
  packageName?: string;
  rowCount?: number;
  /** Ownership for tools and prompt pieces is inferred rather than authoritative. */
  attribution: 'exact' | 'inferred';
  notes?: string[];
}

export interface HardFinding {
  type: 'tool-name' | 'intercept' | 'incompatible';
  detail: string;
}

export interface ConflictEdge {
  id: string;
  a: string;
  b: string;
  kind: 'hard' | 'soft';
  /** 0-100 overlap score. */
  score: number;
  reasons: string[];
  keywords: string[];
  hardFindings?: HardFinding[];
}

export interface Suggestion {
  id: string;
  pluginId: string;
  action: Exclude<PluginMode, 'core'>;
  reason: string;
  savesTokens: number;
  relatedPluginId?: string;
  severity: 'high' | 'medium';
}

export interface AdapterCapabilities {
  /** True when apply() can change live runtime state without a restart. */
  hotReload: boolean;
  /** True when a plugin can be placed in a true lazy / deferred mode. */
  lazyLoad: boolean;
  /** True when individual tools can be switched independently. */
  toolToggle: boolean;
  /** True when hard conflicts are observed from live runtime facts. */
  hardConflict: boolean;
  /** True when every token / tool is attributed to its owning plugin with certainty. */
  exactAttribution: boolean;
  /** True when apply() writes real profile configuration. */
  writesProfile: boolean;
}

export interface AdapterInfo {
  kind: 'mock' | 'dsh';
  label: string;
  degraded: boolean;
  capabilities: AdapterCapabilities;
  notes: string[];
  profileDir?: string;
  dshVersion?: string;
}

export interface AdapterSnapshot {
  plugins: PluginNode[];
  contextWindow: number;
  info: AdapterInfo;
  /** Raw assembled system prompt when the real adapter can read it. */
  rawPrompt?: string;
  rawTools?: Array<{ name: string; description: string; parameters: Record<string, unknown>; deferLoading?: true }>;
}

export interface StageOperation {
  pluginId: string;
  mode?: PluginMode;
  /** Explicit tool states to apply (only for adapters with toolToggle). */
  tools?: Record<string, boolean>;
}

export interface JournalRecord {
  id: string;
  appliedAt: string;
  backupDir?: string;
  operations: StageOperation[];
  previous: StageOperation[];
  summary: string;
  application: 'applied' | 'restart-required' | 'partial' | 'failed';
  pendingRestart: number;
  undone?: boolean;
}

export interface ApplyOperationResult {
  pluginId: string;
  ok: boolean;
  application: 'applied' | 'restart-required' | 'failed' | 'skipped';
  detail?: string;
}

export interface ApplyResult {
  application: 'applied' | 'restart-required' | 'partial' | 'failed';
  operations: ApplyOperationResult[];
  summary: string;
  pendingRestart: number;
  backupDir?: string;
}

export interface StagedChange {
  pluginId: string;
  pluginName: string;
  fromMode: PluginMode;
  toMode: PluginMode;
  deltaTokens: number;
  toolChanges: Array<{ name: string; from: boolean; to: boolean }>;
}

export interface GravityState {
  info: AdapterInfo;
  contextWindow: number;
  plugins: PluginNode[];
  conflicts: ConflictEdge[];
  totals: {
    injectedTokens: number;
    potentialTokens: number;
    baseInjectedTokens: number;
    percent: number;
    health: HealthState;
    mountedCount: number;
    totalCount: number;
    conflictCount: number;
    hardConflictCount: number;
    stagedDelta: number;
    stagedDeltaPct: number;
  };
  staged: StagedChange[];
  stagedCount: number;
  suggestions: Suggestion[];
  highlightIds: string[];
  lastChange: JournalRecord | null;
  rawPrompt?: string;
  rawTools?: AdapterSnapshot['rawTools'];
  updatedAt: string;
}

export interface StageRequest {
  operations: Array<{
    pluginId: string;
    mode?: PluginMode;
    tools?: Record<string, boolean>;
  }>;
}

export interface StageResponse {
  ok: boolean;
  state?: GravityState;
  error?: string;
}

export interface ApplyResponse {
  ok: boolean;
  state?: GravityState;
  result?: ApplyResult;
  error?: string;
}

export interface RollbackResponse {
  ok: boolean;
  state?: GravityState;
  error?: string;
}

export interface HealthPalette {
  label: string;
  core: string;
  mid: string;
  glow: string;
  rim: string;
}

export const CATEGORY_META: Record<PluginCategory, { label: string; color: string }> = {
  code: { label: '代码与文件', color: '#5B7FA6' },
  retrieval: { label: '检索与联网', color: '#4E8C87' },
  vision: { label: '视觉与浏览器', color: '#766B9A' },
  memory: { label: '记忆与知识库', color: '#A68D67' },
  mcp: { label: '外部 MCP / 集成', color: '#A46B58' },
  utility: { label: '通用工具', color: '#7C8798' },
};

export const MODE_META: Record<PluginMode, { label: string; orbitLabel: string; short: string }> = {
  core: { label: '常驻内轨', orbitLabel: 'CORE BELT', short: '常驻' },
  ondemand: { label: '按需加载', orbitLabel: 'TRANSFER ORBIT', short: '按需' },
  dormant: { label: '休眠停泊', orbitLabel: 'KUIPER BELT', short: '休眠' },
};

export function healthOf(percent: number): HealthState {
  if (percent > 82) return 'crowded';
  if (percent >= 60) return 'elevated';
  return 'healthy';
}

export function healthPalette(health: HealthState): HealthPalette {
  switch (health) {
    case 'elevated':
      return { label: '偏高', core: '#FDF3DC', mid: '#D99B43', glow: '#D99B43', rim: '#FFE8BF' };
    case 'crowded':
      return { label: '拥挤', core: '#FFE5E2', mid: '#DC5F5F', glow: '#DC5F5F', rim: '#FFC9C3' };
    default:
      return { label: '最优', core: '#F4F7FB', mid: '#60A5FA', glow: '#60A5FA', rim: '#DCEBFF' };
  }
}
