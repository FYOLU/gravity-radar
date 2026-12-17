import type { PluginNode, ToolSpec } from './types';

/**
 * Token figures intentionally follow DeepSeek Harness's fixed-density estimator
 * (four characters per token plus structural overhead). It is an approximation,
 * never a billing-grade tokenizer. All UI surfaces carrying these values mark
 * them with a tilde.
 */
export const CHARS_PER_TOKEN = 4;
export const BLOCK_OVERHEAD = 4;

export function estimateTextTokens(text: string, overhead = BLOCK_OVERHEAD): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return Math.ceil(trimmed.length / CHARS_PER_TOKEN) + overhead;
}

export function estimateToolTokens(schema: { name: string; description: string; parameters: Record<string, unknown> }): number {
  return Math.ceil(JSON.stringify(schema).length / CHARS_PER_TOKEN) + BLOCK_OVERHEAD;
}

export function toolSpecFromSeed(seed: {
  name: string;
  description: string;
  parameters?: Record<string, unknown>;
  enabled?: boolean;
  deferred?: boolean;
}): ToolSpec {
  const parameters = seed.parameters ?? { type: 'object', properties: {}, additionalProperties: false };
  return {
    name: seed.name,
    description: seed.description,
    parameters,
    tokens: estimateToolTokens({ name: seed.name, description: seed.description, parameters }),
    enabled: seed.enabled ?? true,
    ...(seed.deferred ? { deferred: true } : {}),
  };
}

/**
 * The on-demand stub is the small always-visible manifest: plugin identity,
 * a one-line purpose, and the names of its tools. It models native deferred
 * loading without charging the full schemas until invoked.
 */
export function estimateOnDemandStub(seed: {
  name: string;
  description: string;
  tools: Array<{ name: string }>;
}): number {
  const manifest = `${seed.name}: ${seed.description}\nTools: ${seed.tools.map((tool) => tool.name).join(', ')}`;
  return estimateTextTokens(manifest);
}

export function tokenPartsFor(systemPrompt: string, tools: ToolSpec[], rules: string[]): {
  system: number;
  tools: number;
  rules: number;
  total: number;
} {
  const system = estimateTextTokens(systemPrompt);
  const toolTokens = tools.filter((tool) => tool.enabled).reduce((sum, tool) => sum + tool.tokens, 0);
  const rulesTokens = rules.reduce((sum, rule) => sum + estimateTextTokens(rule), 0);
  return { system, tools: toolTokens, rules: rulesTokens, total: system + toolTokens + rulesTokens };
}

/** Recalculate active token figures for a plugin after mode/tool overrides. */
export function hydratePluginTokens(plugin: PluginNode): PluginNode {
  const parts = tokenPartsFor(plugin.systemPrompt, plugin.tools, plugin.rules);
  const injected = plugin.mode === 'core'
    ? parts.total
    : plugin.mode === 'ondemand'
      ? Math.min(plugin.onDemandTokens, parts.total)
      : 0;
  return {
    ...plugin,
    tokenParts: parts,
    totalTokens: parts.total,
    injectedTokens: injected,
    tools: plugin.tools.map((tool) => ({ ...tool })),
  };
}

export function formatTokens(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 100_000) return `${Math.round(value / 1000)}k`;
  if (abs >= 10_000) return `${(value / 1000).toFixed(1)}k`;
  if (abs >= 1000) return `${(value / 1000).toFixed(abs >= 10_000 ? 1 : 2)}k`;
  return String(value);
}

export function formatInt(value: number): string {
  return new Intl.NumberFormat('en-US').format(value);
}
