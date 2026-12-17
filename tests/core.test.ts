import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildMockPlugins, MOCK_PLUGIN_SEEDS } from '../src-core/mock-data';
import { analyzeConflicts, similarityFromTexts, tokenize } from '../src-core/conflicts';
import { computeSuggestions } from '../src-core/suggestions';
import { GravityEngine, GravityError } from '../src-core/engine';
import { MockAdapter } from '../src-core/adapters/mock';
import { healthOf } from '../src-core/types';
import { estimateOnDemandStub, estimateTextTokens, formatInt, formatTokens } from '../src-core/token';
import type { PluginNode } from '../src-core/types';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gravity-test-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('mock universe', () => {
  it('contains a rich, internally consistent plugin set', () => {
    expect(MOCK_PLUGIN_SEEDS.length).toBe(16);
    const plugins = buildMockPlugins();
    expect(new Set(plugins.map((p) => p.id)).size).toBe(16);
    expect(new Set(plugins.map((p) => p.category))).toEqual(new Set(['code', 'retrieval', 'vision', 'memory', 'mcp', 'utility']));
    expect(plugins.some((p) => p.mode === 'core')).toBe(true);
    expect(plugins.some((p) => p.mode === 'ondemand')).toBe(true);
    expect(plugins.some((p) => p.mode === 'dormant')).toBe(true);
    expect(plugins.filter((p) => p.tools.length >= 4).length).toBeGreaterThanOrEqual(6);
    for (const plugin of plugins) {
      expect(plugin.totalTokens).toBe(plugin.tokenParts.system + plugin.tokenParts.tools + plugin.tokenParts.rules);
      expect(plugin.injectedTokens).toBe(plugin.mode === 'core' ? plugin.totalTokens : plugin.mode === 'ondemand' ? Math.min(plugin.onDemandTokens, plugin.totalTokens) : 0);
      expect(plugin.tools.every((tool) => tool.tokens > 0)).toBe(true);
    }
    const total = plugins.reduce((sum, p) => sum + p.injectedTokens, 0);
    expect(total).toBeGreaterThan(6000);
    expect(total).toBeLessThan(64000);
    expect(healthOf(19.4)).toBe('healthy');
    expect(healthOf(60)).toBe('elevated');
    expect(healthOf(82)).toBe('elevated');
    expect(healthOf(82.1)).toBe('crowded');
  });

  it('on-demand stub stays much smaller than the full plugin', () => {
    const plugin = buildMockPlugins().find((p) => p.id === 'prompt-lab')!;
    expect(plugin.onDemandTokens).toBeLessThan(plugin.totalTokens * 0.25);
    const stub = estimateOnDemandStub({ name: plugin.name, description: plugin.description, tools: plugin.tools });
    expect(stub).toBe(plugin.onDemandTokens);
  });
});

describe('conflict engine', () => {
  it('tokenizes identifiers and CJK text deterministically', () => {
    expect(tokenize('apply_patch ReadFile 上下文')).toEqual(['apply', 'patch', 'read', 'file', '上下', '下文']);
    expect(tokenize('the and of')).toEqual([]);
    expect(similarityFromTexts('search the web page', 'search the web')).toBeGreaterThan(0.5);
  });

  it('finds hard tool collisions and semantic overlaps', () => {
    const plugins = buildMockPlugins();
    const edges = analyzeConflicts(plugins);
    const hard = edges.filter((edge) => edge.kind === 'hard');
    const soft = edges.filter((edge) => edge.kind === 'soft');
    expect(hard.some((edge) => [edge.a, edge.b].sort().join('|') === ['code-surgeon', 'file-atlas'].sort().join('|'))).toBe(true);
    expect(hard[0].reasons.join(' ')).toContain('apply_patch');
    expect(hard[0].score).toBeGreaterThanOrEqual(84);
    expect(soft.length).toBeGreaterThanOrEqual(3);
    const memoryPair = soft.find((edge) => [edge.a, edge.b].sort().join('|') === ['mnemo-archive', 'notebook-memory'].sort().join('|'));
    expect(memoryPair).toBeTruthy();
    expect(memoryPair!.score).toBeGreaterThanOrEqual(34);
    expect(memoryPair!.keywords.length).toBeGreaterThan(0);
    for (const edge of edges) {
      expect(edge.score).toBeLessThanOrEqual(100);
      expect(edge.a).not.toBe(edge.b);
    }
  });

  it('ignores dormant plugins and respects disabled tools', () => {
    const plugins = buildMockPlugins();
    const dormant = plugins.filter((p) => p.mode === 'dormant').map((p) => p.id);
    const edges = analyzeConflicts(plugins);
    for (const edge of edges) {
      expect(dormant).not.toContain(edge.a);
      expect(dormant).not.toContain(edge.b);
    }
    const disabled: PluginNode[] = plugins.map((p) => p.id === 'code-surgeon'
      ? { ...p, tools: p.tools.map((t) => (t.name === 'apply_patch' ? { ...t, enabled: false } : t)) }
      : p);
    const after = analyzeConflicts(disabled);
    const pair = after.find((edge) => [edge.a, edge.b].sort().join('|') === ['code-surgeon', 'file-atlas'].sort().join('|'));
    expect(pair?.kind).not.toBe('hard');
  });

  it('builds a bounded slimming plan saving the expected kinds of plugins', () => {
    const plugins = buildMockPlugins();
    const edges = analyzeConflicts(plugins);
    const suggestions = computeSuggestions(plugins, edges, { lazyLoad: true });
    expect(suggestions.length).toBeGreaterThanOrEqual(3);
    expect(suggestions.length).toBeLessThanOrEqual(4);
    const byId = new Map(plugins.map((p) => [p.id, p]));
    for (const suggestion of suggestions) {
      expect(suggestion.savesTokens).toBeGreaterThan(0);
      const plugin = byId.get(suggestion.pluginId)!;
      expect(plugin.mode).toBe('core');
      expect(['ondemand', 'dormant']).toContain(suggestion.action);
      expect(suggestion.savesTokens).toBe(plugin.injectedTokens - (suggestion.action === 'ondemand' ? plugin.onDemandTokens : 0));
    }
    const hardSuggestion = suggestions.find((s) => s.id.startsWith('hard:'));
    expect(hardSuggestion?.action).toBe('dormant');
    expect(suggestions.find((s) => s.pluginId === 'prompt-lab')?.action).toBe('ondemand');
    const withoutLazy = computeSuggestions(plugins, edges, { lazyLoad: false });
    expect(withoutLazy.some((s) => s.action === 'ondemand')).toBe(false);
  });
});

describe('engine staging, apply and rollback', () => {
  async function makeEngine(stateFile?: string) {
    const adapter = new MockAdapter({ stateFile, contextWindow: 64_000 });
    const engine = new GravityEngine({ adapter, dataDir: dir });
    const state = await engine.init();
    return { adapter, engine, state };
  }

  it('never writes during staging and recalculates totals and conflicts', async () => {
    const stateFile = path.join(dir, 'mock-state.json');
    const { engine, state } = await makeEngine(stateFile);
    expect(state.plugins.length).toBe(16);
    expect(state.totals.health).toBe('healthy');
    const baseTotal = state.totals.injectedTokens;
    expect(fs.existsSync(stateFile)).toBe(false);

    const next = engine.setMode('code-surgeon', 'dormant');
    expect(next.stagedCount).toBe(1);
    expect(next.totals.injectedTokens).toBeLessThan(baseTotal);
    expect(next.totals.stagedDelta).toBeLessThan(0);
    expect(next.conflicts.some((edge) => edge.kind === 'hard')).toBe(false);
    expect(next.totals.stagedDeltaPct).toBeLessThan(0);
    expect(fs.existsSync(stateFile)).toBe(false);
    // State must still report original server-side runtime.
    const toolNext = engine.setToolEnabled('file-atlas', 'move_file', false);
    expect(toolNext.staged.find((change) => change.pluginId === 'file-atlas')?.toolChanges).toHaveLength(1);
    const reset = engine.resetStage();
    expect(reset.stagedCount).toBe(0);
    expect(reset.totals.injectedTokens).toBe(baseTotal);
    expect(reset.totals.stagedDelta).toBe(0);
  });

  it('stages the slimming plan without touching disk', async () => {
    const stateFile = path.join(dir, 'mock-state.json');
    const { engine, state } = await makeEngine(stateFile);
    const savings = state.suggestions.reduce((sum, suggestion) => sum + suggestion.savesTokens, 0);
    const staged = engine.stageSlimPlan();
    expect(staged.stagedCount).toBe(state.suggestions.length);
    expect(staged.totals.stagedDelta).toBe(-savings);
    expect(staged.highlightIds.length).toBe(staged.stagedCount);
    expect(fs.existsSync(stateFile)).toBe(false);
  });

  it('rejects unsupported or invalid stage operations without throwing away earlier staging', async () => {
    const { engine } = await makeEngine();
    engine.setMode('code-surgeon', 'dormant');
    expect(() => engine.setMode('code-surgeon', 'ondemand')).not.toThrow();
    expect(() => engine.setMode('file-atlas', 'ondemand')).not.toThrow();
    expect(() => engine.setMode('file-atlas', 'warp' as never)).toThrow(GravityError);
    expect(engine.getState().staged.map((change) => change.pluginId)).toContain('code-surgeon');
    expect(engine.getState().staged.map((change) => change.pluginId)).toContain('file-atlas');
    expect(() => engine.setMode('no-such-plugin', 'dormant')).toThrow(GravityError);
    expect(() => engine.setToolEnabled('web-scout', 'nope', false)).toThrow(GravityError);
    await expect(engine.applyStage()).resolves.toBeTruthy();
  });

  it('applies atomically with a timestamped backup and can roll back', async () => {
    const stateFile = path.join(dir, 'mock-state.json');
    const { engine, state } = await makeEngine(stateFile);
    const baseTotal = state.totals.injectedTokens;
    engine.stageSlimPlan();
    const beforeApply = engine.getState();
    const { state: applied, result } = await engine.applyStage();
    expect(result.application).toBe('applied');
    expect(result.backupDir).toBeTruthy();
    expect(fs.existsSync(path.join(result.backupDir!, 'mock-state.json'))).toBe(true);
    expect(fs.existsSync(stateFile)).toBe(true);
    expect(applied.stagedCount).toBe(0);
    expect(applied.highlightIds).toEqual([]);
    expect(applied.totals.injectedTokens).toBeLessThan(baseTotal);
    expect(applied.lastChange?.backupDir).toBe(result.backupDir);
    const persisted = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    expect(persisted.version).toBe(1);
    expect(persisted.plugins.find((p: any) => p.id === 'code-surgeon').mode).toBe('dormant');
    expect(fs.existsSync(path.join(dir, 'journal.json'))).toBe(true);

    // A fresh adapter over the same state demonstrates persistence.
    const second = await makeEngine(stateFile);
    expect(second.state.totals.injectedTokens).toBe(applied.totals.injectedTokens);
    expect(second.state.stagedCount).toBe(0);

    const { state: rolledBack, result: rollbackResult } = await second.engine.rollbackLast();
    expect(rollbackResult.application).toBe('applied');
    expect(rolledBack.totals.injectedTokens).toBe(baseTotal);
    expect(rolledBack.stagedCount).toBe(0);
    expect(rolledBack.plugins.find((p) => p.id === 'code-surgeon')?.mode).toBe('core');
    expect(fs.existsSync(path.join(rollbackResult.backupDir!, 'mock-state.json'))).toBe(true);
    const persistedAgain = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    expect(persistedAgain.plugins.find((p: any) => p.id === 'code-surgeon').mode).toBe('core');
    await expect(second.engine.rollbackLast()).rejects.toThrow('没有可撤销');
  });

  it('does not apply an empty staging set', async () => {
    const { engine } = await makeEngine();
    await expect(engine.applyStage()).rejects.toThrow('没有已暂存');
  });
});

describe('format helpers', () => {
  it('formats token counts consistently', () => {
    expect(formatTokens(4820)).toBe('4.82k');
    expect(formatTokens(24800)).toBe('24.8k');
    expect(formatInt(128000)).toBe('128,000');
    expect(estimateTextTokens('')).toBe(0);
  });
});
