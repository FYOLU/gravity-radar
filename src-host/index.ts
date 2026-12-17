import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GravityEngine } from '../src-core/engine';
import { DshAdapter } from '../src-core/adapters/dsh';
import { startGravityServer, openInBrowser, type GravityServerHandle } from '../src-server/server';
import { markFirstRunOpened, shouldOpenOnFirstRun } from './first-run';
import { createGravityCommand } from './command';

/* eslint-disable @typescript-eslint/no-explicit-any */

export const name = 'gravity-radar';

export interface GravityPluginConfig {
  /** 0 lets the OS pick a free loopback port. */
  port?: number;
  /** Open the default browser when DSH activates the plugin. */
  autoOpen?: boolean;
  /** Open the star map once, on the first activation after installation. */
  openOnFirstRun?: boolean;
  /** Register the `/gravity` slash command (default true). */
  command?: boolean;
  /** Optional override for the context window used in the occupancy gauge. */
  contextWindow?: number;
  /** Optional directory for runtime descriptor, journals and backups. */
  dataDir?: string;
}

/**
 * DSH Host half of Gravity. It hosts the local visualization service inside the
 * running DSH process so DshAdapter can read live prompt assembly and reuse
 * plugin-manager atomic writes + HMR. The server binds to 127.0.0.1 only.
 */
export function apply(ctx: any, config: GravityPluginConfig = {}): void {
  const dataDir = config.dataDir
    ?? path.join(process.env.DSH_HOME ?? path.join(os.homedir(), '.dsh'), 'gravity');
  const firstRun = shouldOpenOnFirstRun(dataDir, config.openOnFirstRun);
  let handle: GravityServerHandle | undefined;
  let engine: GravityEngine | undefined;
  let disposed = false;

  const startPromise = (async () => {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      const adapter = new DshAdapter({
        ctx,
        contextWindow: typeof config.contextWindow === 'number' && config.contextWindow > 0 ? config.contextWindow : undefined,
        dataDir,
        dshVersion: '0.3.0-rc.3',
      });
      engine = new GravityEngine({ adapter, dataDir });
      await engine.init();
      const webDir = fileURLToPath(new URL('../../web-dist', import.meta.url));
      const beginServer = () => startGravityServer({
        engine: engine!,
        webDir,
        port: typeof config.port === 'number' && config.port >= 0 ? config.port : 0,
        open: config.autoOpen === true || firstRun,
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
      if (firstRun) markFirstRunOpened(dataDir);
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

  // `/gravity` reopens the star map in any later session: without it the page
  // would only be reachable on the very first activation or from a terminal.
  if (config.command !== false && typeof ctx.inject === 'function') {
    const definition = createGravityCommand({
      awaitReady: () => startPromise,
      snapshot: () => (handle ? { ready: true, url: handle.url, launchUrl: handle.launchUrl } : null),
      open: (url) => openInBrowser(url),
    });
    ctx.inject(['commands'], (commandCtx: any) => {
      const register = () => commandCtx.commands.register(definition);
      if (typeof commandCtx.effect === 'function') {
        commandCtx.effect(register, 'gravity-radar: /gravity command');
      } else {
        register();
      }
    });
  }
}
