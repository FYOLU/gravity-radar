import type { AdapterCapabilities, ConflictEdge, PluginNode, Suggestion } from './types';

/**
 * Produce a conservative slimming plan. Suggestions never touch disk on their
 * own: the caller stages them as a sandbox change and the user must apply.
 */
export function computeSuggestions(
  plugins: PluginNode[],
  edges: ConflictEdge[],
  capabilities: Pick<AdapterCapabilities, 'lazyLoad'>,
): Suggestion[] {
  const byId = new Map(plugins.map((plugin) => [plugin.id, plugin]));
  const chosen = new Set<string>();
  const suggestions: Suggestion[] = [];

  const softFallback = capabilities.lazyLoad ? 'ondemand' : 'dormant';

  for (const edge of edges) {
    const a = byId.get(edge.a);
    const b = byId.get(edge.b);
    if (!a || !b) continue;
    if (a.mode !== 'core' || b.mode !== 'core') continue;
    // Prefer keeping the larger, more heavily embedded neighbour.
    const [drop, keep] = a.injectedTokens === b.injectedTokens
      ? (a.id < b.id ? [b, a] : [a, b])
      : (a.injectedTokens < b.injectedTokens ? [a, b] : [b, a]);
    if (chosen.has(drop.id) || chosen.has(keep.id)) continue;

    if (edge.kind === 'hard') {
      if (drop.mode === 'dormant') continue;
      chosen.add(drop.id);
      chosen.add(keep.id);
      suggestions.push({
        id: `hard:${edge.id}`,
        pluginId: drop.id,
        action: 'dormant',
        relatedPluginId: keep.id,
        reason: `${drop.name} 与 ${keep.name} 存在硬冲突（${edge.reasons.join('、')}）。保留 ${keep.name}，将 ${drop.name} 移至外轨可消除冲突。`,
        savesTokens: drop.injectedTokens,
        severity: 'high',
      });
      continue;
    }

    if (edge.score >= 42 && drop.injectedTokens - drop.onDemandTokens > 150) {
      chosen.add(drop.id);
      chosen.add(keep.id);
      const target = softFallback;
      const saves = target === 'ondemand'
        ? Math.max(0, drop.injectedTokens - drop.onDemandTokens)
        : drop.injectedTokens;
      suggestions.push({
        id: `overlap:${edge.id}`,
        pluginId: drop.id,
        action: target,
        relatedPluginId: keep.id,
        reason: `${drop.name} 与 ${keep.name} 功能高度重叠（${edge.score}% · ${edge.keywords.slice(0, 3).join(' / ')}）。保留 ${keep.name}，将 ${drop.name} ${target === 'ondemand' ? '设为按需加载' : '移至外轨'}。`,
        savesTokens: saves,
        severity: edge.score >= 60 ? 'high' : 'medium',
      });
    }
  }

  // Heavy, prompt-dense, low-tool-count plugins are good on-demand candidates.
  const heavy = plugins
    .filter((plugin) => plugin.mode === 'core'
      && !chosen.has(plugin.id)
      && plugin.tools.length <= 3
      && plugin.injectedTokens >= 900
      && plugin.tokenParts.system > plugin.tokenParts.tools)
    .sort((a, b) => b.injectedTokens - a.injectedTokens);
  for (const plugin of heavy) {
    if (chosen.has(plugin.id)) continue;
    const target = softFallback;
    const saves = target === 'ondemand' ? Math.max(0, plugin.injectedTokens - plugin.onDemandTokens) : plugin.injectedTokens;
    chosen.add(plugin.id);
    suggestions.push({
      id: `heavy:${plugin.id}`,
      pluginId: plugin.id,
      action: target,
      reason: `${plugin.name} 是低工具密度的重型插件：仅 ${plugin.tools.length} 个工具，却常驻约 ${plugin.injectedTokens.toLocaleString('en-US')} tokens 的系统指令。${target === 'ondemand' ? '设为按需加载可在调用时再载入完整提示词。' : '移至外轨可释放这部分常驻上下文。'}`,
      savesTokens: saves,
      severity: 'medium',
    });
  }

  return suggestions
    .filter((suggestion) => suggestion.savesTokens > 0)
    .sort((a, b) => (a.severity === b.severity ? b.savesTokens - a.savesTokens : a.severity === 'high' ? -1 : 1))
    .slice(0, 4);
}
