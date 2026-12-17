import { Check, Crosshair, ListBullets, MapTrifold, WarningCircle, X } from '@phosphor-icons/react';
import type { GravityState } from '../../src-core/types';
import { formatInt } from '../lib/format';

export type MapFilter = 'all' | 'mounted' | 'dormant' | 'conflict';
export type ToastTone = 'success' | 'error' | 'neutral' | 'warning';

export interface ToastItem {
  id: string;
  message: string;
  tone: ToastTone;
  actionLabel?: string;
  onAction?: () => void;
  detail?: string;
}

interface BottomCenterProps {
  state: GravityState;
  viewMode: 'orrery' | 'list';
  filter: MapFilter;
  busy: 'apply' | 'rollback' | 'slim' | null;
  toasts: ToastItem[];
  onViewChange: (view: 'orrery' | 'list') => void;
  onFilterChange: (filter: MapFilter) => void;
  onResetView: () => void;
  onDiscard: () => void;
  onApply: () => void;
  onDismissToast: (id: string) => void;
}

const FILTERS: Array<{ id: MapFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'mounted', label: '已挂载' },
  { id: 'dormant', label: '休眠' },
  { id: 'conflict', label: '有冲突' },
];

export function BottomCenter({
  state, viewMode, filter, busy, toasts, onViewChange, onFilterChange, onResetView, onDiscard, onApply, onDismissToast,
}: BottomCenterProps) {
  const staged = state.staged;
  const delta = state.totals.stagedDelta;
  const pct = state.totals.stagedDeltaPct;
  const stagedToolOnly = staged.length > 0 && staged.every((change) => change.toolChanges.length > 0 && change.fromMode === change.toMode);
  const pctText = `${pct > 0 ? '+' : pct < 0 ? '−' : ''}${Math.abs(pct).toFixed(1)}%`;

  return (
    <div className="bottom-stack">
      {toasts.length > 0 && (
        <div className="toast-stack" aria-live="polite">
          {toasts.map((toast) => (
            <div key={toast.id} className={`toast glass-panel tone-${toast.tone}`} role="status">
              <span className="toast-icon">
                {toast.tone === 'success' ? <Check size={13} weight="bold" /> : toast.tone === 'error' ? <WarningCircle size={15} weight="regular" /> : <span className="toast-dot" />}
              </span>
              <div className="toast-copy">
                <span className="toast-message">{toast.message}</span>
                {toast.detail && <span className="toast-detail">{toast.detail}</span>}
              </div>
              {toast.actionLabel && toast.onAction && (
                <button type="button" className="toast-action" onClick={() => { toast.onAction?.(); onDismissToast(toast.id); }}>
                  {toast.actionLabel}
                </button>
              )}
              <button type="button" className="toast-close" onClick={() => onDismissToast(toast.id)} aria-label="关闭提示">
                <X size={11} weight="bold" />
              </button>
            </div>
          ))}
        </div>
      )}

      {staged.length > 0 && (
        <div className="staging-bar glass-panel" data-hud-interactive="true" role="status" aria-live="polite">
          <div className="stage-kicker">
            <span className="stage-pulse" />
            <span>演练预览</span>
          </div>
          <span className="stage-divider" />
          <div className="stage-copy">
            <span className="stage-title">已暂存 <b>{staged.length}</b> 项变动</span>
            <span className="stage-dot">·</span>
            <span className={`stage-savings ${delta > 0 ? 'is-increase' : delta < 0 ? 'is-saving' : ''}`}>
              {delta < 0 ? '预计节省 ' : delta > 0 ? '预计增加 ' : ''}
              {delta !== 0 ? `${delta > 0 ? '+' : '−'}${formatInt(Math.abs(delta))} tokens ` : '上下文占用不变 '}
              {delta !== 0 && `(${pctText})`}
            </span>
            {stagedToolOnly && <span className="stage-tool-note">单工具开关</span>}
          </div>
          <div className="stage-actions">
            <button type="button" className="btn-quiet" onClick={onDiscard} disabled={busy !== null}>放弃</button>
            <button type="button" className="btn-apply" onClick={onApply} disabled={busy !== null} title="应用前自动创建带时间戳的配置备份">
              {busy === 'apply' ? <span className="btn-spinner" /> : <Check size={12} weight="bold" />}
              {busy === 'apply' ? '应用中…' : '应用变更'}
            </button>
          </div>
        </div>
      )}

      <div className="bottom-dock glass-panel" data-hud-interactive="true" role="toolbar" aria-label="星图控制坞">
        <div className="view-switch" role="tablist" aria-label="视图">
          <button type="button" role="tab" aria-selected={viewMode === 'orrery'} className={`view-tab ${viewMode === 'orrery' ? 'is-active' : ''}`} onClick={() => onViewChange('orrery')}>
            <MapTrifold size={14} weight="regular" />
            <span>星图</span>
          </button>
          <button type="button" role="tab" aria-selected={viewMode === 'list'} className={`view-tab ${viewMode === 'list' ? 'is-active' : ''}`} onClick={() => onViewChange('list')}>
            <ListBullets size={14} weight="regular" />
            <span>列表</span>
          </button>
        </div>
        <span className="dock-divider" />
        <div className="filter-group" role="group" aria-label="筛选行星">
          {FILTERS.map((item) => (
            <button
              key={item.id} type="button"
              className={`filter-pill ${filter === item.id ? 'is-active' : ''} ${item.id === 'conflict' && state.totals.conflictCount > 0 ? 'has-conflict' : ''}`}
              aria-pressed={filter === item.id}
              onClick={() => onFilterChange(item.id)}
            >
              {item.id === 'conflict' && state.totals.conflictCount > 0 && <i className="conflict-dot" />}
              {item.label}
            </button>
          ))}
        </div>
        <span className="dock-divider" />
        <button type="button" className="dock-icon-btn" onClick={onResetView} aria-label="平滑复位视角" title="复位视角（也可双击星图空白处）">
          <Crosshair size={15} weight="regular" />
        </button>
      </div>
    </div>
  );
}
