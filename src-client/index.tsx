import React, { Component, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../src/App';
import cssTextModule from './gravity.css';

// gravity.css is an esbuild text module (scripts/build-client.mjs); vite/client's
// wildcard CSS declaration still types it as a style module, so narrow it here.
const cssText = cssTextModule as unknown as string;

/* eslint-disable @typescript-eslint/no-explicit-any */

export const name = 'gravity-radar';

const PANEL_ID = 'gravity-radar';
const API_BASE = '/api/gravity';

class PanelBoundary extends Component<{ children?: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: unknown): void {
    // Keep one broken render from blanking the whole slot entry.
    console.error('[gravity] panel render failed', error);
  }

  render(): React.ReactNode {
    if (this.state.failed) {
      return (
        <div className="gravity-embed-root" style={{ padding: 24, color: '#C9D5E4' }}>
          Gravity 面板渲染失败，请重新打开该面板。
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * The main-panel surface: a shadow-root island so Gravity's deep-space styles
 * cannot leak into DSH and DSH's theme rules cannot repaint the orrery.
 * `transform: translateZ(0)` on the island turns it into the containing block
 * of the app's `position: fixed` layers, so the star map fills the panel
 * instead of the viewport; the size observer feeds `--gravity-vw/--gravity-vh`
 * to the stylesheet so viewport-sized rules track the panel.
 */
function GravityPanel(): React.ReactElement {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.dataset.gravityRadar = 'embed';
    style.textContent = cssText;
    const mount = document.createElement('div');
    mount.className = 'gravity-embed-root';
    shadow.append(style, mount);
    const syncSize = () => {
      const rect = mount.getBoundingClientRect();
      mount.style.setProperty('--gravity-vw', `${Math.max(1, Math.round(rect.width))}px`);
      mount.style.setProperty('--gravity-vh', `${Math.max(1, Math.round(rect.height))}px`);
    };
    syncSize();
    const sizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncSize) : null;
    sizeObserver?.observe(mount);
    const root = createRoot(mount);
    root.render(
      <PanelBoundary>
        <App transport={{ apiBase: API_BASE, poll: true, pollMs: 2000 }} />
      </PanelBoundary>,
    );
    return () => {
      sizeObserver?.disconnect();
      root.unmount();
      shadow.replaceChildren();
    };
  }, []);

  return (
    <div
      ref={hostRef}
      data-gravity-radar="panel"
      style={{ flex: '1 1 auto', minHeight: 0, minWidth: 0, width: '100%', height: '100%', display: 'flex' }}
    />
  );
}

/** The 16-18px sidebar glyph; inherits the host row's colour through currentColor. */
function GravityIcon(props: { size?: number; active?: boolean }): React.ReactElement {
  const size = typeof props.size === 'number' ? props.size : 16;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" style={{ display: 'block' }}>
      <circle cx="12" cy="12" r="3.1" fill="currentColor" />
      <ellipse cx="12" cy="12" rx="9.6" ry="4.4" stroke="currentColor" strokeWidth="1.4" transform="rotate(-26 12 12)" />
      <circle cx="19.1" cy="7.5" r="1.5" fill="currentColor" />
    </svg>
  );
}

function registerCommand(ctx: any): void {
  if (typeof ctx.inject !== 'function') return;
  ctx.inject(['commandUi', 'layout'], (scope: any) => {
    const contribution = {
      name: 'gravity',
      label: () => 'Gravity 星图',
      description: () => '在侧边栏打开 Gravity 上下文与插件雷达',
      available: () => true,
      ui: {
        kind: 'action' as const,
        run: () => {
          try { scope.layout.selectPanel(PANEL_ID); } catch { /* layout is optional in host-less test trees */ }
        },
      },
    };
    const install = () => scope.commandUi.register(contribution);
    if (typeof scope.effect === 'function') scope.effect(install, 'gravity-radar: /gravity command');
    else install();
  });
}

export function apply(ctx: any): void {
  ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID }, GravityPanel));
  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 50,
    label: () => 'Gravity',
  }, GravityIcon));
  registerCommand(ctx);
}

export const inject = ['slots'];
