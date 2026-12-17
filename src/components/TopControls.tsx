import { ArrowsClockwise, Link as LinkIcon, MagnifyingGlass, Pause, Play, Sparkle, Tag } from '@phosphor-icons/react';

interface TopControlsProps {
  showArcs: boolean;
  showOrbitLabels: boolean;
  paused: boolean;
  suggestionCount: number;
  onToggleArcs: () => void;
  onToggleLabels: () => void;
  onTogglePause: () => void;
  onOpenSearch: () => void;
  onSlim: () => void;
  onRefresh?: () => void;
  refreshBusy?: boolean;
  isLive?: boolean;
}

export function TopControls({
  showArcs, showOrbitLabels, paused, suggestionCount,
  onToggleArcs, onToggleLabels, onTogglePause, onOpenSearch, onSlim, onRefresh, refreshBusy, isLive,
}: TopControlsProps) {
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || '');
  return (
    <nav className="top-controls glass-panel" data-hud-interactive="true" aria-label="Gravity controls">
      <button type="button" className="search-trigger" onClick={onOpenSearch} aria-label="搜索插件或工具">
        <MagnifyingGlass size={15} weight="regular" />
        <span className="search-placeholder">搜索插件或工具</span>
        <kbd>{isMac ? '⌘ K' : 'Ctrl K'}</kbd>
      </button>
      <span className="controls-divider" />
      <div className="toggle-group" role="group" aria-label="星图开关">
        <button type="button" className={`control-toggle ${showArcs ? 'is-on' : ''}`} aria-pressed={showArcs} onClick={onToggleArcs} title="显示或隐藏引力冲突弧线">
          <LinkIcon size={14} weight="regular" />
          <span>冲突弧线</span>
        </button>
        <button type="button" className={`control-toggle ${showOrbitLabels ? 'is-on' : ''}`} aria-pressed={showOrbitLabels} onClick={onToggleLabels} title="显示或隐藏轨道层级标签">
          <Tag size={14} weight="regular" />
          <span>轨道标签</span>
        </button>
        <button type="button" className={`control-toggle ${paused ? 'is-on' : ''}`} aria-pressed={paused} onClick={onTogglePause} title={paused ? '继续缓慢公转' : '暂停公转'}>
          {paused ? <Play size={13} weight="fill" /> : <Pause size={13} weight="regular" />}
          <span>{paused ? '继续公转' : '暂停公转'}</span>
        </button>
      </div>
      <span className="controls-divider" />
      {isLive && onRefresh && (
        <button type="button" className="icon-bubble" onClick={onRefresh} disabled={refreshBusy} aria-label="刷新实时快照" title="刷新实时快照">
          <ArrowsClockwise size={14} weight="regular" className={refreshBusy ? 'spin' : undefined} />
        </button>
      )}
      <button type="button" className="slim-trigger" onClick={onSlim} title="仅进入沙盒演练，不直接写入配置">
        <Sparkle size={14} weight="regular" />
        <span>智能减负</span>
        {suggestionCount > 0 && <em className="slim-count">{suggestionCount}</em>}
      </button>
    </nav>
  );
}
