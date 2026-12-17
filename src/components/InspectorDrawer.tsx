import { useEffect, useMemo, useRef, useState } from 'react';
import type * as React from 'react';
import { ArrowUpRight, CaretDown, CaretRight, Check, X } from '@phosphor-icons/react';
import {
  CATEGORY_META, MODE_META,
  type ConflictEdge, type GravityState, type PluginMode, type PluginNode, type Suggestion,
} from '../../src-core/types';
import { clamp, hexToRgb, mixHex } from '../lib/color';
import { formatInt } from '../lib/format';
import { PlanetGlyph, hasPlanetRing, planetRadius } from './PlanetGlyph';
import type { Selection } from './Orrery';

interface InspectorDrawerProps {
  state: GravityState;
  selection: Exclude<Selection, null>;
  toolFocus: { name: string; nonce: number } | null;
  onClose: () => void;
  onFocusPlanet: (id: string, toolName?: string) => void;
  onStageMode: (pluginId: string, mode: PluginMode) => void;
  onStageTool: (pluginId: string, toolName: string, enabled: boolean) => void;
}

function modeActionText(action: Exclude<PluginMode, 'core'>): string {
  return action === 'ondemand' ? '设为按需加载' : '移至外轨休眠';
}

function MiniPlanet({ plugin, uid, size = 140, light = { x: -0.62, y: -0.78 } }: { plugin: PluginNode; uid: string; size?: number; light?: { x: number; y: number } }) {
  const baseR = planetRadius(plugin);
  const radius = clamp(baseR * (size >= 120 ? 1.36 : 0.84), size >= 120 ? 23 : 13, size >= 120 ? 38 : 22);
  const view = size >= 120 ? 86 : 52;
  return (
    <svg className="mini-planet-svg" width={size} height={size} viewBox={`${-view} ${-view} ${view * 2} ${view * 2}`} aria-hidden="true">
      <PlanetGlyph plugin={plugin} radius={radius} light={light} uid={uid} time={0} showMoons={size >= 120} />
    </svg>
  );
}

function Switch({ checked, disabled, label, onChange }: { checked: boolean; disabled?: boolean; label: string; onChange: (next: boolean) => void }) {
  return (
    <button
      type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled}
      className={`switch ${checked ? 'is-on' : ''}`}
      onClick={(event) => { event.stopPropagation(); onChange(!checked); }}
    >
      <span className="switch-knob" />
    </button>
  );
}

function recordSaturation(color: string, mode: PluginMode): string {
  if (mode !== 'dormant') return color;
  const [r, g, b] = hexToRgb(color);
  const l = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
  return `rgb(${l + 12}, ${l + 16}, ${l + 22})`;
}

export function InspectorDrawer({ state, selection, toolFocus, onClose, onFocusPlanet, onStageMode, onStageTool }: InspectorDrawerProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const [showSchema, setShowSchema] = useState(false);
  const [highlightTool, setHighlightTool] = useState<string | null>(null);
  const [highlightTick, setHighlightTick] = useState(0);
  void highlightTick;

  const selectionKey = selection.type === 'planet' ? `planet:${selection.id}` : `edge:${selection.id}`;
  useEffect(() => {
    setShowSchema(false);
    setHighlightTool(null);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    closeRef.current?.focus?.({ preventScroll: true });
  }, [selectionKey]);

  useEffect(() => {
    if (!toolFocus || selection.type !== 'planet') return;
    const root = scrollRef.current;
    if (!root) return;
    setShowSchema(false);
    const rows = Array.from(root.querySelectorAll<HTMLElement>('[data-tool-name]'));
    const target = rows.find((row) => row.dataset.toolName === toolFocus.name);
    setHighlightTool(toolFocus.name);
    setHighlightTick((value) => value + 1);
    if (target) {
      window.setTimeout(() => {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 120);
    }
    const timer = window.setTimeout(() => setHighlightTool(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toolFocus?.nonce, toolFocus?.name, selection.type]);

  const activeEdge = selection.type === 'edge' ? state.conflicts.find((edge) => edge.id === selection.id) ?? null : null;

  return (
    <aside className={`inspector-drawer glass-panel ${selection.type === 'edge' ? 'is-edge' : ''}`} data-hud-interactive="true" role="dialog" aria-modal="false" aria-label={selection.type === 'planet' ? '行星检视' : '引力关联诊断'}>
      <div className="drawer-scroll" ref={scrollRef}>
        {selection.type === 'planet' ? (
          <PlanetContent
            state={state} pluginId={selection.id} showSchema={showSchema} toggleSchema={() => setShowSchema((value) => !value)}
            highlightTool={highlightTool} onClose={onClose} onFocusPlanet={onFocusPlanet} onStageMode={onStageMode} onStageTool={onStageTool}
            closeRef={closeRef}
          />
        ) : activeEdge ? (
          <EdgeContent state={state} edge={activeEdge} onClose={onClose} onFocusPlanet={onFocusPlanet} />
        ) : null}
      </div>
      {selection.type === 'edge' && activeEdge ? (
        <EdgeFooter state={state} edge={activeEdge} onClose={onClose} onStageMode={onStageMode} />
      ) : selection.type === 'planet' && state.plugins.some((plugin) => plugin.id === selection.id) ? (
        <PlanetFooter state={state} pluginId={selection.id} onStageMode={onStageMode} />
      ) : null}
    </aside>
  );
}

/* ------------------------------------------------------------------ */
/* Planet inspector                                                    */
/* ------------------------------------------------------------------ */

interface PlanetContentProps {
  state: GravityState;
  pluginId: string;
  showSchema: boolean;
  toggleSchema: () => void;
  highlightTool: string | null;
  onClose: () => void;
  onFocusPlanet: (id: string, toolName?: string) => void;
  onStageMode: (pluginId: string, mode: PluginMode) => void;
  onStageTool: (pluginId: string, toolName: string, enabled: boolean) => void;
  closeRef: React.RefObject<HTMLButtonElement | null>;
}

function PlanetContent({ state, pluginId, showSchema, toggleSchema, highlightTool, onClose, onFocusPlanet, onStageMode, onStageTool, closeRef }: PlanetContentProps) {
  const plugin = state.plugins.find((row) => row.id === pluginId);
  if (!plugin) return null;
  const color = plugin.mode === 'dormant' ? '#8A94A4' : CATEGORY_META[plugin.category].color;
  const share = state.totals.injectedTokens > 0 ? (plugin.injectedTokens / state.totals.injectedTokens) * 100 : 0;
  const parts = plugin.tokenParts;
  const denominator = Math.max(1, parts.total);
  const staged = state.staged.find((change) => change.pluginId === plugin.id);
  const related = state.conflicts.filter((edge) => edge.a === plugin.id || edge.b === plugin.id);
  const toolTokens = plugin.tools.reduce((sum, tool) => sum + (tool.enabled ? tool.tokens : 0), 0);
  const base = plugin.mode === 'dormant' ? '#7D8796' : color;
  const systemColor = mixHex(base, '#FFFFFF', 0.58);
  const rulesColor = '#C8AD80';

  const shareOfWindow = state.contextWindow > 0 ? (plugin.injectedTokens / state.contextWindow) * 100 : 0;

  return (
    <>
      <header className="drawer-top">
        <div className="drawer-top-left">
          <span className="drawer-eyebrow">PLANET INSPECTOR</span>
          <span className={`attribution-chip ${plugin.attribution === 'exact' ? '' : 'inferred'}`} title={plugin.attribution === 'exact' ? '数据归属精确到该插件' : '真实模式下工具/提示词归属由源码与命名推断'}>
            {plugin.attribution === 'exact' ? '精确归属' : '归属推断'}
          </span>
        </div>
        <button ref={closeRef} type="button" className="drawer-close" onClick={onClose} aria-label="关闭检视抽屉"><X size={14} weight="bold" /></button>
      </header>

      <div className="planet-hero">
        <div className="hero-glyph" style={{ background: `radial-gradient(circle at 46% 44%, ${color}1f, transparent 68%)` }}>
          <MiniPlanet plugin={plugin} uid="drawer" size={142} />
        </div>
        <div className="hero-copy">
          <div className="hero-title-row">
            <h2>{plugin.name}</h2>
          </div>
          <div className="hero-meta">
            <span className="version-pill mono">v{plugin.version}</span>
            <span className="category-meta"><i style={{ background: color }} />{CATEGORY_META[plugin.category].label}</span>
            <span className={`mode-chip mode-${plugin.mode}`}><i />{MODE_META[plugin.mode].label}</span>
          </div>
          <p className="hero-desc">{plugin.description}</p>
        </div>
      </div>

      <div className="hero-metrics">
        <div className="hero-metric">
          <span className="metric-label">当前注入</span>
          <span className="metric-value mono">{plugin.injectedTokens > 0 ? `~${formatInt(plugin.injectedTokens)}` : '0'}<small> tokens</small></span>
        </div>
        <div className="hero-metric">
          <span className="metric-label">占已挂载</span>
          <span className="metric-value mono">{plugin.injectedTokens > 0 ? `${share.toFixed(1)}%` : '—'}</span>
        </div>
        <div className="hero-metric">
          <span className="metric-label">满额总量</span>
          <span className="metric-value mono">~{formatInt(plugin.totalTokens)}<small> tokens</small></span>
        </div>
      </div>
      {staged && (
        <div className="staged-note">
          <span className="stage-pulse" />
          <span>演练中 · {staged.fromMode !== staged.toMode ? `将${MODE_META[staged.toMode].label}` : `调整 ${staged.toolChanges.length} 个工具`}</span>
          <span className="staged-delta mono">{staged.deltaTokens === 0 ? '±0' : `${staged.deltaTokens > 0 ? '+' : '−'}${formatInt(Math.abs(staged.deltaTokens))} tokens`}</span>
        </div>
      )}
      <div className="hero-context-note">
        当前注入约占上下文窗口的 <span className="mono">{plugin.injectedTokens > 0 ? `${shareOfWindow.toFixed(2)}%` : '0.00%'}</span>。所有数值带 ≈ 含义，采用固定密度估算。
      </div>

      <section className="drawer-section">
        <div className="section-head">
          <h3>上下文构成</h3>
          <span className="section-hint">≈ 估算值</span>
        </div>
        <div className="composition-bar" role="img" aria-label={`System Prompt ${parts.system} tokens，Tool Schemas ${parts.tools} tokens，Rules ${parts.rules} tokens`}>
          {parts.system > 0 && <span className="composition-seg" style={{ width: `${(parts.system / denominator) * 100}%`, background: systemColor }} title={`System Prompt · ~${formatInt(parts.system)} tokens`} />}
          {parts.tools > 0 && <span className="composition-seg" style={{ width: `${(parts.tools / denominator) * 100}%`, background: color }} title={`Tool Schemas · ~${formatInt(parts.tools)} tokens`} />}
          {parts.rules > 0 && <span className="composition-seg" style={{ width: `${(parts.rules / denominator) * 100}%`, background: rulesColor }} title={`Rules · ~${formatInt(parts.rules)} tokens`} />}
        </div>
        <div className="composition-legend">
          <div className="legend-item" title="插件贡献的系统指令原文">
            <span className="legend-dot" style={{ background: systemColor }} /><span className="legend-label">System Prompt</span>
            <span className="legend-value mono">~{formatInt(parts.system)}</span>
          </div>
          <div className="legend-item" title="工具名称、描述与参数 Schema 的序列化开销">
            <span className="legend-dot" style={{ background: color }} /><span className="legend-label">Tool Schemas</span>
            <span className="legend-value mono">~{formatInt(parts.tools)}</span>
          </div>
          <div className="legend-item" title="tool:* 指引、规则与约束文本">
            <span className="legend-dot" style={{ background: rulesColor }} /><span className="legend-label">Rules</span>
            <span className="legend-value mono">~{formatInt(parts.rules)}</span>
          </div>
        </div>
      </section>

      <section className="drawer-section">
        <div className="section-head">
          <h3>卫星工具</h3>
          <span className="section-hint">{plugin.tools.length} 颗星尘 · ~{formatInt(toolTokens)} tokens</span>
        </div>
        {plugin.tools.length === 0 ? (
          <div className="empty-block">此插件没有归属到它的工具。<br /><small>{plugin.mode === 'dormant' ? '休眠状态下不注入工具，挂载后可读取完整清单。' : '它可能只提供界面或运行服务，不直接占用模型上下文。'}</small></div>
        ) : (
          <div className="tool-list">
            {plugin.tools.map((tool) => (
              <div
                key={tool.name} data-tool-name={tool.name}
                className={`tool-row ${tool.enabled ? '' : 'is-off'} ${highlightTool === tool.name ? 'is-highlighted' : ''}`}
              >
                <div className="tool-main">
                  <div className="tool-name-row">
                    <span className="tool-name mono">{tool.name}</span>
                    {tool.deferred && <span className="deferred-chip" title="DSH 工具 Schema 原生标记 deferLoading">deferred</span>}
                    {!tool.enabled && <span className="off-chip">off</span>}
                  </div>
                  <p className="tool-desc">{tool.description}</p>
                </div>
                <div className="tool-side">
                  <span className="tool-tokens mono">~{formatInt(tool.tokens)}</span>
                  {state.info.capabilities.toolToggle ? (
                    <Switch
                      checked={tool.enabled}
                      disabled={plugin.mode === 'dormant'}
                      label={`${tool.enabled ? '停用' : '启用'} ${tool.name}`}
                      onChange={(next) => onStageTool(plugin.id, tool.name, next)}
                    />
                  ) : (
                    <span className="tool-readonly" title="当前适配器不支持单工具开关">只读</span>
                  )}
                </div>
              </div>
            ))}
            {!state.info.capabilities.toolToggle && (
              <div className="inline-note">当前 DSH 公共接口不支持对第三方工具逐个启停；此处仅展示只读诊断。</div>
            )}
            {state.info.capabilities.toolToggle && plugin.mode === 'dormant' && (
              <div className="inline-note">休眠中的插件不注入工具；挂载回内轨或设为按需后，可逐个调整卫星。</div>
            )}
          </div>
        )}
      </section>

      <section className="drawer-section">
        <div className="section-head">
          <h3>引力关联</h3>
          <span className="section-hint">{related.length > 0 ? `${related.length} 条诊断` : '无冲突'}</span>
        </div>
        {related.length === 0 ? (
          <div className="empty-relations">
            <div className="empty-relation-orbit" aria-hidden="true"><i /></div>
            <div>
              <span>当前没有检测到冲突或显著重叠。</span>
              <small>引力关联仅在常驻内轨的插件之间计算；休眠或按需加载的行星不参与竞争。</small>
            </div>
          </div>
        ) : (
          <div className="relations-list">
            {related.map((edge) => {
              const otherId = edge.a === plugin.id ? edge.b : edge.a;
              const other = state.plugins.find((row) => row.id === otherId);
              if (!other) return null;
              const suggestion = state.suggestions.find((item) => item.id === `hard:${edge.id}` || item.id === `overlap:${edge.id}`);
              return (
                <RelationCard
                  key={edge.id} edge={edge} current={plugin} other={other} suggestion={suggestion}
                  onFocusOther={() => onFocusPlanet(other.id)} onAdopt={() => suggestion && onStageMode(suggestion.pluginId, suggestion.action)}
                  onSleepSelf={() => onStageMode(plugin.id, 'dormant')}
                />
              );
            })}
          </div>
        )}
      </section>

      <section className="drawer-section schema-section">
        <button type="button" className={`schema-toggle ${showSchema ? 'is-open' : ''}`} onClick={toggleSchema} aria-expanded={showSchema}>
          <span>{showSchema ? <CaretDown size={12} weight="bold" /> : <CaretRight size={12} weight="bold" />}查看原始 Schema 摘要</span>
          <em className="mono">RAW</em>
        </button>
        {showSchema && (
          <div className="schema-panel">
            <div className="schema-block">
              <span className="schema-label">SYSTEM PROMPT</span>
              {plugin.systemPrompt ? <pre className="schema-code">{plugin.systemPrompt}</pre> : <div className="schema-empty">该插件没有可直接归属的系统提示词原文。真实模式只能读取全局装配文本，无法可靠拆回各个 bundle。</div>}
            </div>
            <div className="schema-block">
              <span className="schema-label">RULES / GUIDANCE · {plugin.rules.length}</span>
              {plugin.rules.length > 0 ? (
                <div className="schema-rules">
                  {plugin.rules.map((rule, index) => <div key={index} className="schema-rule"><i>{String(index + 1).padStart(2, '0')}</i><span>{rule}</span></div>)}
                </div>
              ) : <div className="schema-empty">无独立规则文本。</div>}
            </div>
            <div className="schema-block">
              <span className="schema-label">TOOL SCHEMAS · {plugin.tools.length}</span>
              {plugin.tools.length > 0 ? (
                <pre className="schema-code schema-tools-code">{plugin.tools.map((tool) => {
                  const props = ((tool.parameters as any)?.properties ?? {}) as Record<string, any>;
                  const required = new Set<string>(((tool.parameters as any)?.required ?? []) as string[]);
                  const signature = Object.entries(props).map(([key, value]) => `${key}${required.has(key) ? '' : '?'}: ${typeof value?.type === 'string' ? value.type : 'any'}`).join(', ');
                  return `tool ${tool.name}(${signature})\n  tokens ≈ ${tool.tokens}\n  ${tool.description}`;
                }).join('\n\n')}</pre>
              ) : <div className="schema-empty">没有归属到该插件的工具 Schema。</div>}
            </div>
            <div className="schema-foot">摘要仅用于本地诊断；真实模式下原始 System Prompt 可能包含运行时路径，请勿随截图外传。</div>
          </div>
        )}
      </section>
    </>
  );
}

function RelationCard({ edge, current, other, suggestion, onFocusOther, onAdopt, onSleepSelf }: {
  edge: ConflictEdge; current: PluginNode; other: PluginNode; suggestion?: Suggestion; onFocusOther: () => void; onAdopt: () => void; onSleepSelf: () => void;
}) {
  const isHard = edge.kind === 'hard';
  const otherColor = other.mode === 'dormant' ? '#8A94A4' : CATEGORY_META[other.category].color;
  return (
    <div className={`relation-card ${isHard ? 'is-hard' : 'is-soft'}`}>
      <button type="button" className="relation-main" onClick={onFocusOther} title={`镜头定位到 ${other.name}`}>
        <span className="relation-mark" style={{ background: otherColor, boxShadow: `0 0 9px ${otherColor}66` }} />
        <span className="relation-who">
          <span className="relation-name">{other.name}</span>
          <span className="relation-kind">{isHard ? '硬冲突' : '软重叠'}</span>
        </span>
        <span className="relation-score mono">{edge.score}%</span>
        <ArrowUpRight size={12} weight="regular" className="relation-arrow" />
      </button>
      <div className="relation-reasons">
        {edge.reasons.map((reason, index) => <span key={index}>{reason}</span>)}
      </div>
      {edge.keywords.length > 0 && (
        <div className="relation-keywords">
          {edge.keywords.map((keyword) => <span key={keyword} className="keyword-chip">#{keyword}</span>)}
        </div>
      )}
      <div className="relation-actions">
        {suggestion && suggestion.relatedPluginId ? (
          <>
            <span className="relation-rec">
              建议保留 {suggestion.pluginId === other.id ? current.name : other.name} · {suggestion.pluginId === current.id ? '休眠本项' : modeActionText(suggestion.action as Exclude<PluginMode, 'core'>)}
            </span>
            <button type="button" className="mini-btn accent" onClick={onAdopt}>保留推荐项</button>
          </>
        ) : (
          <>
            <span className="relation-rec">可先保留当前配置，或降低本项占用。</span>
            {current.mode !== 'dormant' && <button type="button" className="mini-btn" onClick={onSleepSelf}>移至外轨休眠</button>}
          </>
        )}
      </div>
    </div>
  );
}

function PlanetFooter({ state, pluginId, onStageMode }: { state: GravityState; pluginId: string; onStageMode: (pluginId: string, mode: PluginMode) => void }) {
  const plugin = state.plugins.find((row) => row.id === pluginId);
  if (!plugin) return null;
  const caps = state.info.capabilities;
  return (
    <footer className="drawer-footer">
      <div className="mode-actions" role="group" aria-label="轨道挂载操作">
        <button type="button" className={`mode-btn ${plugin.mode === 'core' ? 'is-current' : ''}`} onClick={() => onStageMode(plugin.id, 'core')} aria-pressed={plugin.mode === 'core'}>
          {plugin.mode === 'core' && <Check size={11} weight="bold" />}
          挂载到内轨
        </button>
        <button
          type="button"
          className={`mode-btn ${plugin.mode === 'ondemand' ? 'is-current' : ''}`}
          onClick={() => onStageMode(plugin.id, 'ondemand')}
          disabled={!caps.lazyLoad}
          aria-pressed={plugin.mode === 'ondemand'}
          title={caps.lazyLoad ? '仅保留轻量发现清单，调用时再载入完整上下文' : '当前 DSH 版本不支持插件级按需加载'}
        >
          {plugin.mode === 'ondemand' && <Check size={11} weight="bold" />}
          设为按需加载
        </button>
        <button type="button" className={`mode-btn ${plugin.mode === 'dormant' ? 'is-current' : ''}`} onClick={() => onStageMode(plugin.id, 'dormant')} aria-pressed={plugin.mode === 'dormant'}>
          {plugin.mode === 'dormant' && <Check size={11} weight="bold" />}
          移至外轨休眠
        </button>
      </div>
      <div className="footer-note">
        {!caps.lazyLoad
          ? 'DSH 当前仅支持工具级 deferLoading，插件级按需加载按真实能力禁用。'
          : caps.writesProfile ? '应用时先备份 profile 文件，再由 DSH pluginManager 原子写入并热重载。' : '应用前自动生成带时间戳的备份；演练期间不会写入磁盘。'}
      </div>
    </footer>
  );
}

/* ------------------------------------------------------------------ */
/* Gravity link (edge) inspector                                       */
/* ------------------------------------------------------------------ */

function EdgeContent({ state, edge, onClose, onFocusPlanet }: { state: GravityState; edge: ConflictEdge; onClose: () => void; onFocusPlanet: (id: string) => void }) {
  const a = state.plugins.find((plugin) => plugin.id === edge.a);
  const b = state.plugins.find((plugin) => plugin.id === edge.b);
  if (!a || !b) return null;
  const isHard = edge.kind === 'hard';
  return (
    <>
      <header className="drawer-top">
        <div className="drawer-top-left">
          <span className="drawer-eyebrow">GRAVITY LINK</span>
          <span className={`attribution-chip ${isHard ? 'hard' : 'inferred'}`}>{isHard ? '硬冲突 · 已证实' : '软重叠 · 语义推断'}</span>
        </div>
        <button type="button" className="drawer-close" onClick={onClose} aria-label="关闭检视抽屉"><X size={14} weight="bold" /></button>
      </header>

      <h2 className="edge-heading">引力关联诊断</h2>
      <div className="edge-pair">
        <button type="button" className="edge-node" onClick={() => onFocusPlanet(a.id)} title={`定位到 ${a.name}`}>
          <MiniPlanet plugin={a} uid="edge-a" size={78} light={{ x: 0.7, y: -0.2 }} />
          <span className="edge-node-name">{a.name}</span>
          <span className="edge-node-meta mono">~{formatInt(a.injectedTokens)} tokens</span>
        </button>
        <div className={`edge-score ${isHard ? 'is-hard' : 'is-soft'}`}>
          <span className="edge-score-number mono">{edge.score}<small>%</small></span>
          <span className="edge-score-label">重叠度</span>
          <span className="edge-link-line" aria-hidden="true"><i /></span>
        </div>
        <button type="button" className="edge-node" onClick={() => onFocusPlanet(b.id)} title={`定位到 ${b.name}`}>
          <MiniPlanet plugin={b} uid="edge-b" size={78} light={{ x: -0.7, y: -0.2 }} />
          <span className="edge-node-name">{b.name}</span>
          <span className="edge-node-meta mono">~{formatInt(b.injectedTokens)} tokens</span>
        </button>
      </div>

      <div className={`edge-kind-banner ${isHard ? 'is-hard' : 'is-soft'}`}>
        <span className="edge-kind-mark" />
        <div>
          <strong>{isHard ? '硬冲突' : '软重叠'}</strong>
          <p>{isHard ? '两个插件在注册表层面发生功能碰撞，建议保留一方并休眠另一方，避免工具歧义或重复拦截。' : '两者的工具语义、参数与触发词高度相近，同时常驻会为模型提供冗余选项，并浪费上下文。'}</p>
        </div>
      </div>

      <section className="drawer-section">
        <div className="section-head"><h3>诊断依据</h3><span className="section-hint">{edge.reasons.length} 条事实</span></div>
        <div className="evidence-list">
          {edge.reasons.map((reason, index) => (
            <div key={index} className="evidence-row"><i className="mono">{String(index + 1).padStart(2, '0')}</i><span>{reason}</span></div>
          ))}
        </div>
        {edge.hardFindings && edge.hardFindings.length > 0 && (
          <div className="finding-list">
            {edge.hardFindings.map((finding, index) => {
              const typeLabel = finding.type === 'tool-name' ? '同名工具' : finding.type === 'intercept' ? '重复拦截' : '显式不兼容';
              const detail = finding.detail.startsWith(typeLabel) ? finding.detail.slice(typeLabel.length).trim() : finding.detail;
              return <div key={index} className="finding-chip"><span className="finding-type">{typeLabel}</span>{detail && <span>{detail}</span>}</div>;
            })}
          </div>
        )}
        {edge.keywords.length > 0 && (
          <div className="keyword-block">
            <span className="schema-label">OVERLAP EVIDENCE</span>
            <div className="relation-keywords">
              {edge.keywords.map((keyword) => <span key={keyword} className="keyword-chip">#{keyword}</span>)}
            </div>
          </div>
        )}
        <p className="evidence-note">{isHard ? '硬冲突由同名工具、重复拦截命令或显式不兼容声明触发；百分比来自同一条语义相似度模型。' : '重叠度结合 TF-IDF 余弦与关键词 Jaccard 计算；它是排查线索，不是对插件价值的裁决。'}</p>
      </section>

      <section className="drawer-section">
        <div className="section-head"><h3>涉及行星</h3><span className="section-hint">点击可定位</span></div>
        <div className="edge-planet-list">
          {[a, b].map((plugin) => {
            const share = state.totals.injectedTokens > 0 ? (plugin.injectedTokens / state.totals.injectedTokens) * 100 : 0;
            return (
              <button key={plugin.id} type="button" className="edge-planet-row" onClick={() => onFocusPlanet(plugin.id)}>
                <span className="planet-dot" style={{ background: recordSaturation(CATEGORY_META[plugin.category].color, plugin.mode) }} />
                <span className="edge-planet-name">{plugin.name}</span>
                <span className="edge-planet-cat">{CATEGORY_META[plugin.category].label}</span>
                <span className="edge-planet-mode mono">{MODE_META[plugin.mode].short}</span>
                <span className="edge-planet-tokens mono">~{formatInt(plugin.injectedTokens)} · {share.toFixed(1)}%</span>
                <ArrowUpRight size={11} weight="regular" />
              </button>
            );
          })}
        </div>
      </section>

      <EdgeSuggestionCard state={state} edge={edge} a={a} b={b} />
    </>
  );
}

function pickSuggestion(state: GravityState, edge: ConflictEdge): Suggestion | undefined {
  return state.suggestions.find((item) => item.id === `hard:${edge.id}` || item.id === `overlap:${edge.id}`);
}

function EdgeSuggestionCard({ state, edge, a, b }: { state: GravityState; edge: ConflictEdge; a: PluginNode; b: PluginNode }) {
  const suggestion = pickSuggestion(state, edge);
  const isHard = edge.kind === 'hard';
  if (suggestion) {
    const keep = suggestion.pluginId === a.id ? b : a;
    const drop = suggestion.pluginId === a.id ? a : b;
    return (
      <section className="drawer-section">
        <div className="section-head"><h3>减负建议</h3><span className="section-hint">仅预演，不直接落盘</span></div>
        <div className="suggestion-card">
          <div className="suggestion-title"><span className="suggestion-spark" />建议保留 {keep.name}，{modeActionText(suggestion.action as Exclude<PluginMode, 'core'>)} {drop.name}</div>
          <p>{suggestion.reason}</p>
          <div className="suggestion-savings mono">预计释放 ~{formatInt(suggestion.savesTokens)} tokens</div>
        </div>
      </section>
    );
  }
  const weaker = a.injectedTokens <= b.injectedTokens ? a : b;
  return (
    <section className="drawer-section">
      <div className="section-head"><h3>减负建议</h3><span className="section-hint">暂无自动推荐</span></div>
      <div className="suggestion-card is-quiet">
        <p>{isHard ? '这次碰撞未被自动减负器优先选中，可手动比较两者的用途后保留一方。' : '当前重叠度尚未达到自动建议阈值，建议先保留两者并观察工具调用表现。'}</p>
        <div className="suggestion-savings mono">较小常驻项：{weaker.name} · ~{formatInt(weaker.injectedTokens)} tokens</div>
      </div>
    </section>
  );
}

function EdgeFooter({ state, edge, onClose, onStageMode }: { state: GravityState; edge: ConflictEdge; onClose: () => void; onStageMode: (pluginId: string, mode: PluginMode) => void }) {
  const a = state.plugins.find((plugin) => plugin.id === edge.a);
  const b = state.plugins.find((plugin) => plugin.id === edge.b);
  if (!a || !b) return null;
  const suggestion = pickSuggestion(state, edge);
  const weaker = a.injectedTokens <= b.injectedTokens ? a : b;
  return (
    <footer className="drawer-footer">
      <div className="mode-actions is-two">
        <button type="button" className="mode-btn" onClick={onClose}>保留现状</button>
        {suggestion ? (
          <button type="button" className="mode-btn is-current" onClick={() => onStageMode(suggestion.pluginId, suggestion.action)}>
            保留推荐项 · {modeActionText(suggestion.action as Exclude<PluginMode, 'core'>)} {suggestion.pluginId === a.id ? a.name : b.name}
          </button>
        ) : (
          <button type="button" className="mode-btn is-current" onClick={() => onStageMode(weaker.id, 'dormant')}>
            休眠较小项 · {weaker.name}
          </button>
        )}
      </div>
      <div className="footer-note">此操作仅进入沙盒演练，应用前不会改动任何配置。</div>
    </footer>
  );
}
