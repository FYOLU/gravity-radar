import { healthPalette, type GravityState } from '../../src-core/types';
import { formatInt, formatTokens } from '../lib/format';

export function TopPill({ state }: { state: GravityState }) {
  const { totals, info } = state;
  const palette = healthPalette(totals.health);
  const percent = Math.max(0, Math.min(100, totals.percent));
  const isMock = info.kind === 'mock';
  const radius = 18;
  const circumference = 2 * Math.PI * radius;
  const dash = (percent / 100) * circumference;

  return (
    <section className="top-pill glass-panel" data-hud-interactive="true" aria-label="Context sun gauge">
      <div className="brand-row">
        <div className="brand-lockup">
          <span className="brand-word">GRAVITY</span>
          <span className="brand-sub">Context Radar</span>
        </div>
        {isMock ? <span className="mode-badge demo">DEMO</span> : <span className="mode-badge live"><i />LIVE</span>}
      </div>
      <div className="gauge-row">
        <div className={`gauge-ring health-${totals.health}`} aria-hidden="true">
          <svg viewBox="0 0 48 48" width="48" height="48">
            <circle cx="24" cy="24" r={radius} fill="none" stroke="rgba(255,255,255,0.10)" strokeWidth="2.4" />
            <circle
              cx="24" cy="24" r={radius} fill="none"
              stroke={palette.mid} strokeWidth="2.6" strokeLinecap="round"
              strokeDasharray={`${dash} ${circumference}`}
              transform="rotate(-90 24 24)"
              style={{ transition: 'stroke 0.6s ease, stroke-dasharray 0.7s cubic-bezier(.2,.8,.2,1)' }}
            />
          </svg>
          <span className="gauge-core" style={{ background: palette.core, boxShadow: `0 0 10px ${palette.glow}88, 0 0 2px ${palette.core}` }} />
        </div>
        <div className="gauge-copy">
          <div className="usage-line mono">
            <span className="usage-current">{formatTokens(totals.injectedTokens)}</span>
            <span className="usage-sep">/</span>
            <span className="usage-total">{formatTokens(state.contextWindow)}</span>
            <span className="usage-dot">·</span>
            <span className="usage-percent">{totals.percent.toFixed(1)}%</span>
          </div>
          <div className="status-line">
            <span className={`health-dot ${totals.health}`} />
            <span className="health-label" style={{ color: totals.health === 'healthy' ? '#BED4EF' : palette.mid }}>{palette.label}</span>
            <span className="status-sep">·</span>
            <span className="status-text">{totals.mountedCount} 已挂载</span>
            {totals.hardConflictCount > 0 && (
              <>
                <span className="status-sep">·</span>
                <span className="status-text hard">{totals.hardConflictCount} 硬冲突</span>
              </>
            )}
          </div>
        </div>
      </div>
      {info.degraded && (
        <div className="adapter-note">
          <span className="adapter-note-dot" />
          实时数据 · 归属为推断{info.capabilities.hotReload ? '' : ' · 热更新未启用'}
        </div>
      )}
      <span className="sr-only">已挂载静态上下文约 {formatInt(totals.injectedTokens)} tokens，占 {formatInt(state.contextWindow)} 窗口的 {totals.percent.toFixed(1)}%。</span>
    </section>
  );
}
