import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowsClockwise } from '@phosphor-icons/react';
import type { PluginMode, StageOperation } from '../src-core/types';
import { BottomCenter, type MapFilter, type ToastItem } from './components/BottomCenter';
import { CommandPalette } from './components/CommandPalette';
import { DeepSpaceCanvas } from './components/DeepSpaceCanvas';
import { InspectorDrawer } from './components/InspectorDrawer';
import { ListView } from './components/ListView';
import { Orrery, type FocusRequest, type Selection } from './components/Orrery';
import { TopControls } from './components/TopControls';
import { TopPill } from './components/TopPill';
import { useGravity, type GravityTransportOptions } from './lib/useGravity';
import { useReducedMotion } from './lib/useReducedMotion';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : '发生了未知错误';
}

export interface AppProps {
  /** Omit in the standalone page; the sidebar panel passes its DSH API transport. */
  transport?: GravityTransportOptions;
}

export default function App({ transport }: AppProps = {}) {
  const { state, status, error, actions } = useGravity(transport);
  const reducedMotion = useReducedMotion();
  const [selection, setSelection] = useState<Selection>(null);
  const [viewMode, setViewMode] = useState<'orrery' | 'list'>('orrery');
  const [filter, setFilter] = useState<MapFilter>('all');
  const [showArcs, setShowArcs] = useState(true);
  const [showOrbitLabels, setShowOrbitLabels] = useState(true);
  const [paused, setPaused] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const [toolFocus, setToolFocus] = useState<{ name: string; nonce: number } | null>(null);
  const [resetNonce, setResetNonce] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [busy, setBusy] = useState<'apply' | 'rollback' | 'slim' | null>(null);
  const [refreshBusy, setRefreshBusy] = useState(false);
  const nonceRef = useRef(0);
  const toastTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const dismissToast = useCallback((id: string) => {
    setToasts((previous) => previous.filter((toast) => toast.id !== id));
    const timer = toastTimers.current.get(id);
    if (timer) { clearTimeout(timer); toastTimers.current.delete(id); }
  }, []);

  const pushToast = useCallback((toast: Omit<ToastItem, 'id'>, duration = 8000) => {
    const id = `toast_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((previous) => [...previous.slice(-2), { ...toast, id }]);
    const timer = setTimeout(() => dismissToast(id), duration);
    toastTimers.current.set(id, timer);
    return id;
  }, [dismissToast]);

  const clearToasts = useCallback(() => {
    for (const timer of toastTimers.current.values()) clearTimeout(timer);
    toastTimers.current.clear();
    setToasts([]);
  }, []);

  useEffect(() => () => {
    for (const timer of toastTimers.current.values()) clearTimeout(timer);
    toastTimers.current.clear();
  }, []);

  /* Close an edge inspector when staging removes its edge. */
  useEffect(() => {
    if (!state || !selection) return;
    if (selection.type === 'planet' && !state.plugins.some((plugin) => plugin.id === selection.id)) setSelection(null);
    if (selection.type === 'edge' && !state.conflicts.some((edge) => edge.id === selection.id)) setSelection(null);
  }, [state, selection]);

  /* Global shortcuts: ⌘K / Ctrl+K toggles focus search; Escape closes the topmost layer. */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      if (event.key === 'Escape') {
        if (paletteOpen) { setPaletteOpen(false); return; }
        if (selection) { setSelection(null); }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paletteOpen, selection]);

  const undoLast = useCallback(async () => {
    if (busy) return;
    setBusy('rollback');
    try {
      const json = await actions.rollback();
      if (json?.ok === false || json?.result?.application === 'failed') {
        pushToast({ tone: 'error', message: '撤销失败', detail: json?.result?.summary ?? json?.error ?? '未能恢复上一次状态。' }, 9000);
      } else {
        pushToast({ tone: 'success', message: '已撤销上一次变更', detail: '配置已恢复到变更前状态，并生成了一份回滚备份。' }, 8000);
      }
    } catch (err) {
      pushToast({ tone: 'error', message: '无法撤销上一次变更', detail: errorText(err) }, 9000);
    } finally {
      setBusy(null);
    }
  }, [actions, busy, pushToast]);

  const handleApply = useCallback(async () => {
    if (busy) return;
    setBusy('apply');
    clearToasts();
    try {
      const json = await actions.apply();
      const result = json?.result;
      if (!result) throw new Error(json?.error ?? '未收到变更结果。');
      if (!json.ok || result.application === 'failed') {
        pushToast({ tone: 'error', message: '变更未生效', detail: result.summary }, 10000);
      } else if (result.application === 'applied') {
        pushToast({ tone: 'success', message: '已应用变更 · 配置已备份', detail: result.summary, actionLabel: '撤销', onAction: undoLast }, 11000);
      } else if (result.application === 'restart-required') {
        pushToast({ tone: 'warning', message: '已保存 · 重启 DSH 后生效', detail: result.summary, actionLabel: '撤销', onAction: undoLast }, 12000);
      } else {
        pushToast({ tone: 'warning', message: '部分生效', detail: result.summary, actionLabel: '撤销', onAction: undoLast }, 12000);
      }
    } catch (err) {
      pushToast({ tone: 'error', message: '应用变更失败', detail: errorText(err) }, 9000);
    } finally {
      setBusy(null);
    }
  }, [actions, busy, clearToasts, pushToast, undoLast]);

  const handleDiscard = useCallback(async () => {
    clearToasts();
    try {
      await actions.resetStage();
    } catch (err) {
      pushToast({ tone: 'error', message: '无法放弃演练', detail: errorText(err) }, 8000);
    }
  }, [actions, clearToasts, pushToast]);

  const handleSlim = useCallback(async () => {
    if (busy) return;
    setBusy('slim');
    try {
      await actions.stageSlim();
      pushToast({ tone: 'neutral', message: '瘦身方案已进入演练预览', detail: '可疑的重复或重型插件已在上方高亮，尚未写入任何配置。' }, 6000);
    } catch (err) {
      pushToast({ tone: 'error', message: '暂时无法生成减负方案', detail: errorText(err) }, 8000);
    } finally {
      setBusy(null);
    }
  }, [actions, busy, pushToast]);

  const handleStageMode = useCallback(async (pluginId: string, mode: PluginMode) => {
    try {
      await actions.stageMode(pluginId, mode);
    } catch (err) {
      pushToast({ tone: 'error', message: '无法暂存此变更', detail: errorText(err) }, 8000);
    }
  }, [actions, pushToast]);

  const handleStageTool = useCallback(async (pluginId: string, toolName: string, enabled: boolean) => {
    try {
      await actions.stageTool(pluginId, toolName, enabled);
    } catch (err) {
      pushToast({ tone: 'error', message: '无法暂存单工具开关', detail: errorText(err) }, 8000);
    }
  }, [actions, pushToast]);

  const handleStageBatch = useCallback(async (ids: string[], mode: PluginMode) => {
    const operations: StageOperation[] = ids.map((pluginId) => ({ pluginId, mode }));
    try {
      await actions.stageMany(operations);
    } catch (err) {
      pushToast({ tone: 'error', message: '无法暂存批量变更', detail: errorText(err) }, 8000);
    }
  }, [actions, pushToast]);

  const handleSelectPlanet = useCallback((id: string) => {
    setToolFocus(null);
    setSelection({ type: 'planet', id });
  }, []);

  const handleSelectEdge = useCallback((id: string) => {
    setToolFocus(null);
    setSelection({ type: 'edge', id });
  }, []);

  const handleClearSelection = useCallback(() => {
    setSelection(null);
    setToolFocus(null);
  }, []);

  const focusPlanet = useCallback((id: string, toolName?: string) => {
    setViewMode('orrery');
    setFilter('all');
    setPaletteOpen(false);
    setSelection({ type: 'planet', id });
    nonceRef.current += 1;
    setFocusRequest({ planetId: id, nonce: nonceRef.current });
    if (toolName) {
      nonceRef.current += 1;
      setToolFocus({ name: toolName, nonce: nonceRef.current });
    } else {
      setToolFocus(null);
    }
  }, []);

  const handleResetView = useCallback(() => {
    setResetNonce((value) => value + 1);
  }, []);

  const handleFilterChange = useCallback((next: MapFilter) => {
    setFilter(next);
    setResetNonce((value) => value + 1);
  }, []);

  const handleViewChange = useCallback((next: 'orrery' | 'list') => {
    setViewMode(next);
    if (next === 'orrery') setResetNonce((value) => value + 1);
  }, []);

  const handleRefresh = useCallback(async () => {
    if (refreshBusy) return;
    setRefreshBusy(true);
    try {
      await actions.refresh();
      pushToast({ tone: 'neutral', message: '已刷新实时快照', detail: '已重新读取当前 DSH 的装配与插件状态。' }, 4000);
    } catch (err) {
      pushToast({ tone: 'error', message: '刷新失败', detail: errorText(err) }, 8000);
    } finally {
      setRefreshBusy(false);
    }
  }, [actions, refreshBusy, pushToast]);

  const filteredPlugins = useMemo(() => {
    if (!state) return [];
    if (filter === 'all') return state.plugins;
    if (filter === 'mounted') return state.plugins.filter((plugin) => plugin.mode !== 'dormant');
    if (filter === 'dormant') return state.plugins.filter((plugin) => plugin.mode === 'dormant');
    const conflictIds = new Set<string>();
    for (const edge of state.conflicts) { conflictIds.add(edge.a); conflictIds.add(edge.b); }
    return state.plugins.filter((plugin) => conflictIds.has(plugin.id));
  }, [state, filter]);

  const visibleIds = useMemo(() => new Set(filteredPlugins.map((plugin) => plugin.id)), [filteredPlugins]);

  if (!state) {
    return (
      <div className="app-shell boot-shell">
        <DeepSpaceCanvas />
        <div className="boot-screen">
          <div className="boot-orbit" aria-hidden="true"><i /><i /><i /></div>
          <div className="boot-brand">GRAVITY</div>
          <div className="boot-sub">CONTEXT &amp; PLUGIN RADAR</div>
          {status === 'connecting' || !error ? (
            <>
              <div className="boot-status"><span className="boot-pulse" />正在校准轨道与上下文水位…</div>
              <p className="boot-detail">若长时间停留在此，请确认终端中的 Gravity 服务仍在运行。</p>
            </>
          ) : (
            <>
              <div className="boot-error-title"><ArrowsClockwise size={15} weight="regular" />无法打开本地星图</div>
              <p className="boot-error">{error}</p>
              <div className="boot-commands">
                <code>npm run start</code>
                <span>或</span>
                <code>npx gravity-radar --mock</code>
              </div>
              <p className="boot-detail">启动后请使用终端输出的本地链接（带一次性启动令牌）打开页面。</p>
              <button type="button" className="boot-reload" onClick={() => window.location.reload()}>重新载入</button>
            </>
          )}
        </div>
      </div>
    );
  }

  const drawerOpen = selection !== null;

  return (
    <div className="app-shell">
      <DeepSpaceCanvas />

      <div className={`orrery-wrap ${drawerOpen ? 'with-drawer' : ''} ${viewMode === 'list' ? 'is-hidden' : ''}`}>
        <Orrery
          state={state}
          visibleIds={visibleIds}
          showArcs={showArcs}
          showOrbitLabels={showOrbitLabels}
          showAllEdgeLabels={filter === 'conflict'}
          paused={paused}
          reducedMotion={reducedMotion}
          drawerOpen={drawerOpen}
          selection={selection}
          focusRequest={focusRequest}
          resetNonce={resetNonce}
          onSelectPlanet={handleSelectPlanet}
          onSelectEdge={handleSelectEdge}
          onClearSelection={handleClearSelection}
          onStageMode={(pluginId, mode) => { void handleStageMode(pluginId, mode); }}
        />
      </div>

      {viewMode === 'orrery' && filteredPlugins.length === 0 && (
        <div className="empty-map glass-panel">
          <div className="empty-relation-orbit" aria-hidden="true"><i /></div>
          <div>
            <span>这片轨道暂时空无一物</span>
            <small>{filter === 'conflict' ? '当前没有正在竞争内轨的冲突行星。' : '换一个筛选条件，或回到「全部」继续观察。'}</small>
          </div>
        </div>
      )}

      {viewMode === 'list' && (
        <div className={`list-layer ${state.stagedCount > 0 ? 'has-stage' : ''} ${toasts.length > 0 ? 'has-toast' : ''}`}>
          <ListView
            state={state}
            plugins={filteredPlugins}
            onSelectPlanet={handleSelectPlanet}
            onStageMode={(pluginId, mode) => { void handleStageMode(pluginId, mode); }}
            onStageBatch={handleStageBatch}
          />
        </div>
      )}

      <TopPill state={state} />

      <TopControls
        showArcs={showArcs}
        showOrbitLabels={showOrbitLabels}
        paused={paused}
        suggestionCount={state.suggestions.length}
        onToggleArcs={() => setShowArcs((value) => !value)}
        onToggleLabels={() => setShowOrbitLabels((value) => !value)}
        onTogglePause={() => setPaused((value) => !value)}
        onOpenSearch={() => setPaletteOpen(true)}
        onSlim={() => { void handleSlim(); }}
        onRefresh={handleRefresh}
        refreshBusy={refreshBusy}
        isLive={state.info.kind === 'dsh'}
      />

      <BottomCenter
        state={state}
        viewMode={viewMode}
        filter={filter}
        busy={busy}
        toasts={toasts}
        onViewChange={handleViewChange}
        onFilterChange={handleFilterChange}
        onResetView={handleResetView}
        onDiscard={() => { void handleDiscard(); }}
        onApply={() => { void handleApply(); }}
        onDismissToast={dismissToast}
      />

      {drawerOpen && selection && (
        <InspectorDrawer
          state={state}
          selection={selection}
          toolFocus={toolFocus}
          onClose={handleClearSelection}
          onFocusPlanet={focusPlanet}
          onStageMode={(pluginId, mode) => { void handleStageMode(pluginId, mode); }}
          onStageTool={(pluginId, toolName, enabled) => { void handleStageTool(pluginId, toolName, enabled); }}
        />
      )}

      {paletteOpen && (
        <CommandPalette
          state={state}
          onClose={() => setPaletteOpen(false)}
          onPick={(pluginId, toolName) => focusPlanet(pluginId, toolName)}
        />
      )}

      {state.info.kind === 'dsh' && state.info.degraded && (
        <div className="live-footnote">LIVE · 归属为推断 · 无插件级懒加载</div>
      )}
    </div>
  );
}
