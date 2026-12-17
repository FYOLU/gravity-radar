import { useMemo, useState } from 'react';
import type * as React from 'react';
import { CaretDown, CaretUp, Check, X } from '@phosphor-icons/react';
import { CATEGORY_META, MODE_META, type GravityState, type PluginMode, type PluginNode } from '../../src-core/types';
import { formatInt } from '../lib/format';

interface ListViewProps {
  state: GravityState;
  plugins: PluginNode[];
  onSelectPlanet: (id: string) => void;
  onStageMode: (id: string, mode: PluginMode) => void;
  onStageBatch: (ids: string[], mode: PluginMode) => Promise<void>;
}

type SortKey = 'tokens' | 'name' | 'tools';

function SortButton({ label, active, direction, onClick }: { label: string; active: boolean; direction: 'asc' | 'desc'; onClick: () => void }) {
  return (
    <button type="button" className={`sort-btn ${active ? 'is-active' : ''}`} onClick={onClick}>
      <span>{label}</span>
      {active && (direction === 'desc' ? <CaretDown size={9} weight="bold" /> : <CaretUp size={9} weight="bold" />)}
    </button>
  );
}

export function ListView({ state, plugins, onSelectPlanet, onStageMode, onStageBatch }: ListViewProps) {
  const [sortKey, setSortKey] = useState<SortKey>('tokens');
  const [direction, setDirection] = useState<'asc' | 'desc'>('desc');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batchBusy, setBatchBusy] = useState(false);

  const validIds = useMemo(() => new Set(plugins.map((plugin) => plugin.id)), [plugins]);
  const activeSelected = useMemo(() => new Set([...selected].filter((id) => validIds.has(id))), [selected, validIds]);

  const maxInjected = Math.max(1, ...state.plugins.map((plugin) => plugin.injectedTokens));
  const totalInjected = Math.max(1, state.totals.injectedTokens);

  const edgesByPlugin = useMemo(() => {
    const map = new Map<string, { hard: number; soft: number; topScore: number }>();
    for (const plugin of state.plugins) map.set(plugin.id, { hard: 0, soft: 0, topScore: 0 });
    for (const edge of state.conflicts) {
      for (const id of [edge.a, edge.b]) {
        const row = map.get(id);
        if (!row) continue;
        if (edge.kind === 'hard') row.hard += 1;
        else row.soft += 1;
        row.topScore = Math.max(row.topScore, edge.score);
      }
    }
    return map;
  }, [state.plugins, state.conflicts]);

  const sorted = useMemo(() => {
    const list = [...plugins];
    const factor = direction === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      if (sortKey === 'name') return a.name.localeCompare(b.name) * factor;
      if (sortKey === 'tools') return ((a.tools.filter((tool) => tool.enabled).length) - (b.tools.filter((tool) => tool.enabled).length)) * factor || a.name.localeCompare(b.name);
      return (a.injectedTokens - b.injectedTokens) * factor || (a.totalTokens - b.totalTokens) * factor || a.name.localeCompare(b.name);
    });
    return list;
  }, [plugins, sortKey, direction]);

  function handleSort(key: SortKey) {
    if (sortKey === key) setDirection((current) => (current === 'desc' ? 'asc' : 'desc'));
    else {
      setSortKey(key);
      setDirection(key === 'name' ? 'asc' : 'desc');
    }
  }

  function toggleSelected(id: string, event: React.MouseEvent) {
    event.stopPropagation();
    setSelected((current) => {
      const next = new Set([...current].filter((value) => validIds.has(value)));
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected((current) => {
      const valid = [...current].filter((id) => validIds.has(id));
      if (valid.length === plugins.length && plugins.length > 0) return new Set();
      return new Set(plugins.map((plugin) => plugin.id));
    });
  }

  async function applyBatch(mode: PluginMode) {
    if (activeSelected.size === 0 || batchBusy) return;
    setBatchBusy(true);
    try {
      await onStageBatch([...activeSelected], mode);
      setSelected(new Set());
    } finally {
      setBatchBusy(false);
    }
  }

  const allSelected = plugins.length > 0 && plugins.every((plugin) => activeSelected.has(plugin.id));
  const staleCount = [...selected].filter((id) => !validIds.has(id)).length;
  void staleCount;

  return (
    <section className="list-view glass-panel" data-hud-interactive="true" aria-label="Plugin catalogue">
      <header className="list-header">
        <div className="list-heading">
          <div className="list-eyebrow">CATALOGUE</div>
          <h1>星图编目</h1>
          <p>按常驻上下文开销精确排序，可勾选多颗行星批量演练。</p>
        </div>
        <div className="list-header-right">
          {activeSelected.size > 0 ? (
            <div className="batch-bar">
              <span className="batch-count">已选 <b>{activeSelected.size}</b> 项</span>
              <button type="button" className="batch-btn" onClick={() => applyBatch('core')} disabled={batchBusy}>挂载到内轨</button>
              {state.info.capabilities.lazyLoad && (
                <button type="button" className="batch-btn" onClick={() => applyBatch('ondemand')} disabled={batchBusy}>设为按需</button>
              )}
              <button type="button" className="batch-btn" onClick={() => applyBatch('dormant')} disabled={batchBusy}>休眠</button>
              <button type="button" className="batch-clear" onClick={() => setSelected(new Set())} aria-label="清除选择"><X size={11} weight="bold" /></button>
            </div>
          ) : (
            <div className="list-stats">
              <span><b>{plugins.length}</b> 颗行星</span>
              <i />
              <span><b>{state.totals.mountedCount}</b> 已挂载</span>
              <i />
              <span><b>{state.totals.conflictCount}</b> 组引力关联</span>
            </div>
          )}
        </div>
      </header>

      <div className="list-table">
        <div className="list-row list-headrow" role="row">
          <div className="cell-check">
            <button type="button" role="checkbox" aria-checked={allSelected} aria-label="选择全部当前项目" className={`check-btn ${allSelected ? 'is-checked' : ''}`} onClick={toggleAll}>
              {allSelected && <Check size={10} weight="bold" />}
            </button>
          </div>
          <div className="cell-plugin"><SortButton label="插件" active={sortKey === 'name'} direction={direction} onClick={() => handleSort('name')} /></div>
          <div className="cell-category">类别</div>
          <div className="cell-status">轨道 / 状态</div>
          <div className="cell-tokens"><SortButton label="常驻 Token ≈" active={sortKey === 'tokens'} direction={direction} onClick={() => handleSort('tokens')} /></div>
          <div className="cell-share">占比</div>
          <div className="cell-tools"><SortButton label="工具" active={sortKey === 'tools'} direction={direction} onClick={() => handleSort('tools')} /></div>
          <div className="cell-conflict">引力关联</div>
          <div className="cell-action">快捷演练</div>
        </div>

        <div className="list-body" role="rowgroup">
          {sorted.length === 0 && (
            <div className="list-empty">
              <div className="list-empty-orbit" aria-hidden="true" />
              <span>当前筛选下没有行星</span>
              <small>换一个筛选条件，或切回星图继续观察。</small>
            </div>
          )}
          {sorted.map((plugin) => {
            const color = plugin.mode === 'dormant' ? '#8A94A4' : CATEGORY_META[plugin.category].color;
            const share = state.totals.injectedTokens > 0 ? (plugin.injectedTokens / state.totals.injectedTokens) * 100 : 0;
            const barWidth = plugin.mode === 'dormant' ? 0 : Math.max(2.2, (plugin.injectedTokens / maxInjected) * 100);
            const toolsEnabled = plugin.tools.filter((tool) => tool.enabled).length;
            const edges = edgesByPlugin.get(plugin.id) ?? { hard: 0, soft: 0, topScore: 0 };
            const isChecked = activeSelected.has(plugin.id);
            const isStaged = state.staged.some((change) => change.pluginId === plugin.id);
            const isHighlight = state.highlightIds.includes(plugin.id);
            return (
              <div
                key={plugin.id}
                className={`list-row planet-row ${isChecked ? 'is-selected' : ''} ${plugin.mode === 'dormant' ? 'is-dormant' : ''} ${isStaged ? 'is-staged' : ''} ${isHighlight ? 'is-highlight' : ''}`}
                role="row"
                tabIndex={0}
                onClick={() => onSelectPlanet(plugin.id)}
                onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelectPlanet(plugin.id); } }}
              >
                <div className="cell-check">
                  <button type="button" role="checkbox" aria-checked={isChecked} aria-label={`选择 ${plugin.name}`} className={`check-btn ${isChecked ? 'is-checked' : ''}`} onClick={(event) => toggleSelected(plugin.id, event)}>
                    {isChecked && <Check size={10} weight="bold" />}
                  </button>
                </div>
                <div className="cell-plugin">
                  <span className="planet-dot" style={{ background: color, boxShadow: `0 0 10px ${color}66` }} />
                  <div className="planet-copy">
                    <span className="planet-name">{plugin.name}<em>v{plugin.version}</em></span>
                    <span className="planet-desc">{plugin.description}</span>
                  </div>
                </div>
                <div className="cell-category"><span className="category-tag" style={{ color: plugin.mode === 'dormant' ? '#8A94A4' : color }}>{CATEGORY_META[plugin.category].label}</span></div>
                <div className="cell-status">
                  <span className={`mode-chip mode-${plugin.mode}`}><i />{MODE_META[plugin.mode].short}</span>
                  {isStaged && <span className="row-staged-mark">STAGED</span>}
                </div>
                <div className="cell-tokens">
                  <div className="token-line mono">
                    <span className="token-main">{plugin.mode === 'dormant' ? '0' : `~${formatInt(plugin.injectedTokens)}`}</span>
                    {plugin.mode !== 'core' && <span className="token-total">/ {formatInt(plugin.totalTokens)}</span>}
                  </div>
                  <div className="token-track"><i style={{ width: `${barWidth}%`, background: color }} /></div>
                </div>
                <div className="cell-share mono">{plugin.mode === 'dormant' ? '—' : `${share.toFixed(1)}%`}</div>
                <div className="cell-tools mono">{toolsEnabled}<span className="tools-total">/{plugin.tools.length}</span></div>
                <div className="cell-conflict">
                  {edges.hard > 0 ? (
                    <span className="relation-chip hard"><i />硬冲突 · {edges.hard}</span>
                  ) : edges.soft > 0 ? (
                    <span className="relation-chip soft"><i />重叠 · {edges.soft}</span>
                  ) : (
                    <span className="relation-none">—</span>
                  )}
                </div>
                <div className="cell-action">
                  <button
                    type="button"
                    className="row-action"
                    onClick={(event) => {
                      event.stopPropagation();
                      const target: PluginMode = plugin.mode === 'dormant' ? 'core' : 'dormant';
                      onStageMode(plugin.id, target);
                    }}
                  >
                    {plugin.mode === 'dormant' ? '挂载' : '休眠'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <footer className="list-footer">
        <span>≈ 固定密度估算（约 4 字符 / token），与 DSH Token Meter 同口径，不代表计费精确值。</span>
        <span className="mono">当前筛选 {plugins.length} / {state.plugins.length}</span>
      </footer>
    </section>
  );
}
