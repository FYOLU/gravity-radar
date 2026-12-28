import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GravityEngine } from '../src-core/engine';
import { DshAdapter } from '../src-core/adapters/dsh';
import { startGravityServer, type GravityServerHandle } from '../src-server/server';
import { createGravityFetchRoutes } from './embedded-api';

/* eslint-disable @typescript-eslint/no-explicit-any */

export const name = 'gravity-radar';

export interface GravityPluginConfig {
  /** 0 lets the OS pick a free loopback port for the optional standalone server. */
  port?: number;
  /** Open the default browser when DSH activates the plugin (off by default). */
  autoOpen?: boolean;
  /** Legacy first-run browser launch switch (off by default in 0.2.0). */
  openOnFirstRun?: boolean;
  /** Legacy `/gravity` host command switch (the client owns the command now). */
  command?: boolean;
  /** Optional override for the context window used in the occupancy gauge. */
  contextWindow?: number;
  /** Optional directory for runtime descriptor, journals and backups. */
  dataDir?: string;
}

/**
 * DSH Host half of Gravity.
 *
 * 0.2.0 is a native DSH sidebar tool: the Client half registers a `main` panel
 * and its `sidebar.panellist` entry, and reaches this Host half through exact
 * `/api/gravity/*` fetch routes registered on DSH's own connection. No browser
 * tab is opened and no separate origin is needed.
 *
 * The opt-in loopback HTTP server remains for the standalone page and the CLI
 * (`autoOpen: true` still opens it explicitly).
 */
export function apply(ctx: any, config: GravityPluginConfig = {}): void {
  const dataDir = config.dataDir
    ?? path.join(process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh'), 'gravity');
  let handle: GravityServerHandle | undefined;
  let engine: GravityEngine | undefined;
  let disposed = false;

  const startPromise = (async () => {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      const dshVersion = (() => {
        try {
          const value = ctx.get?.('profileContext')?.runtimeVersion ?? ctx.profileContext?.runtimeVersion;
          return typeof value === 'string' && value ? value : undefined;
        } catch { return undefined; }
      })();
      const adapter = new DshAdapter({
        ctx,
        contextWindow: typeof config.contextWindow === 'number' && config.contextWindow > 0 ? config.contextWindow : undefined,
        dataDir,
        dshVersion,
      });
      engine = new GravityEngine({ adapter, dataDir });
      await engine.init();
      const webDir = fileURLToPath(new URL('../../web-dist', import.meta.url));
      const beginServer = () => startGravityServer({
        engine: engine!,
        webDir,
        port: typeof config.port === 'number' && config.port >= 0 ? config.port : 0,
        open: config.autoOpen === true,
        descriptorPath: path.join(dataDir, 'runtime.json'),
        quiet: true,
      });
      // Detach the HTTP server (and every request listener it creates) from the
      // HMR transaction context that mounted this plugin. Otherwise mutation
      // handlers inherit that context and pluginManager rejects nested calls.
      const hmr = (() => { try { return ctx.get?.('hmr'); } catch { return undefined; } })();
      const executing = hmr?.executing;
      const started: GravityServerHandle = typeof executing?.exit === 'function'
        ? await executing.exit(beginServer)
        : await beginServer();
      handle = started;
      if (disposed) {
        await started.close();
        return;
      }
      console.log(`[gravity] DSH bridge ready: ${started.url}`);
      try { ctx.logger?.info?.(`Gravity radar ready at ${started.url}`); } catch { /* optional logger */ }
    } catch (error) {
      console.error('[gravity] DSH bridge failed to start:', error);
    }
  })();

  const dispose = async () => {
    disposed = true;
    try { await startPromise; } catch { /* already logged */ }
    try { await handle?.close(); } catch { /* ignore */ }
    void engine;
  };

  if (typeof ctx.effect === 'function') {
    ctx.effect(() => () => { void dispose(); });
  } else if (typeof ctx.on === 'function') {
    ctx.on('dispose', () => { void dispose(); });
  }

  // The sidebar panel's data plane: same-origin exact fetch routes on DSH's
  // own connection. `connection` is optional so the plugin still loads in
  // host-only profiles (the standalone HTTP server above keeps working).
  if (typeof ctx.inject === 'function') {
    ctx.inject(['connection'], (connectionCtx: any) => {
      if (!connectionCtx?.connection?.fetch?.register) return;
      const install = () => {
        let alive = true;
        const disposers: Array<() => Promise<void>> = [];
        void startPromise.then(async () => {
          if (!alive || !engine) return;
          for (const route of createGravityFetchRoutes(engine)) {
            if (!alive) break;
            try {
              disposers.push(await connectionCtx.connection.fetch.register(route));
            } catch (error) {
              console.error('[gravity] could not register panel route', route.path, error);
            }
          }
        }).catch(() => { /* start path already logged */ });
        return () => {
          alive = false;
          for (const d of disposers) {
            try { void Promise.resolve(d()).catch(() => {}); } catch { /* ignore */ }
          }
        };
      };
      if (typeof connectionCtx.effect === 'function') connectionCtx.effect(install, 'gravity-radar: panel API');
      else install();
    });
  }
}
