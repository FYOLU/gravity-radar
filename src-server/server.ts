import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { URL } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';
import { GravityEngine, GravityError } from '../src-core/engine';
import type { GravityState, PluginMode, StageOperation } from '../src-core/types';

export interface GravityServerOptions {
  engine: GravityEngine;
  webDir: string;
  port?: number;
  host?: string;
  open?: boolean;
  descriptorPath?: string;
  quiet?: boolean;
  onReady?: (info: { url: string; launchUrl: string; port: number }) => void;
}

export interface GravityServerHandle {
  url: string;
  launchUrl: string;
  port: number;
  close: () => Promise<void>;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

const MAX_BODY = 256 * 1024;

class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function sleepUnused(): void { /* keep module side-effect free */ }
void sleepUnused;

async function readJsonBody(req: http.IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY) throw new HttpError(413, 'payload-too-large', 'Request body is too large.');
    chunks.push(Buffer.from(chunk));
  }
  if (total === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'invalid-json', 'Request body must be valid JSON.');
  }
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(text);
}

/**
 * Hand a URL to the user's default browser without blocking the Host process.
 * The launch is best effort: a headless Host, a locked desktop or a missing
 * handler must never take the Gravity service down, so failures are returned to
 * the caller instead of thrown.
 */
export async function openInBrowser(url: string): Promise<boolean> {
  try {
    const { spawn } = await import('node:child_process');
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
    return true;
  } catch {
    return false;
  }
}

export async function startGravityServer(options: GravityServerOptions): Promise<GravityServerHandle> {
  const { engine, webDir } = options;
  const host = options.host ?? '127.0.0.1';
  if (host !== '127.0.0.1') throw new Error('Gravity only binds to 127.0.0.1.');
  const port = options.port ?? 0;
  const token = crypto.randomBytes(32).toString('base64url');
  const sessions = new Map<string, number>();
  const sessionTtl = 12 * 60 * 60 * 1000;
  let actualPort = port;
  let closed = false;
  let heartbeat: NodeJS.Timeout | undefined;

  const allowedHosts = () => new Set([`127.0.0.1:${actualPort}`, `localhost:${actualPort}`]);
  const devOrigins = new Set(
    (process.env.GRAVITY_DEV_ORIGINS ?? '')
      .split(',')
      .map((value) => value.trim().replace(/^https?:\/\//i, '').toLowerCase())
      .filter(Boolean),
  );

  function validSession(req: http.IncomingMessage): boolean {
    const sid = parseCookies(req.headers.cookie).gravity_session;
    if (!sid) return false;
    const expires = sessions.get(sid);
    if (!expires) return false;
    if (expires < Date.now()) { sessions.delete(sid); return false; }
    return true;
  }

  function checkHost(req: http.IncomingMessage): boolean {
    const header = (req.headers.host ?? '').toLowerCase();
    return allowedHosts().has(header);
  }

  function checkOrigin(req: http.IncomingMessage): boolean {
    const origin = req.headers.origin;
    if (!origin) return true;
    const normalized = origin.replace(/^https?:\/\//i, '').toLowerCase();
    return allowedHosts().has(normalized) || devOrigins.has(normalized);
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (!req.method || !req.url) throw new HttpError(400, 'bad-request', 'Malformed request.');
      if (!checkHost(req)) throw new HttpError(403, 'forbidden-host', 'Unexpected Host header.');
      const url = new URL(req.url, `http://127.0.0.1:${actualPort}`);
      const { pathname } = url;

      if (pathname === '/api/auth' && req.method === 'POST') {
        if (!checkOrigin(req)) throw new HttpError(403, 'forbidden-origin', 'Origin is not allowed.');
        const body = await readJsonBody(req);
        const candidate = typeof body?.token === 'string' ? body.token : '';
        if (!safeEqual(candidate, token)) {
          // Small equalization penalty is unnecessary for a localhost token of 256 bits.
          throw new HttpError(401, 'invalid-token', 'Invalid local session token.');
        }
        const sid = crypto.randomBytes(32).toString('base64url');
        sessions.set(sid, Date.now() + sessionTtl);
        res.setHeader('Set-Cookie', `gravity_session=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${sessionTtl / 1000}`);
        sendJson(res, 200, { ok: true });
        return;
      }

      if (pathname.startsWith('/api/')) {
        if (!validSession(req)) throw new HttpError(401, 'unauthorized', 'A valid Gravity session is required.');
        if (req.method !== 'GET' && !checkOrigin(req)) throw new HttpError(403, 'forbidden-origin', 'Origin is not allowed.');

        if (pathname === '/api/state' && req.method === 'GET') {
          sendJson(res, 200, { ok: true, state: engine.getState() });
          return;
        }
        if (pathname === '/api/stage' && req.method === 'POST') {
          const body = await readJsonBody(req);
          const operations = Array.isArray(body?.operations) ? body.operations as StageOperation[] : [];
          if (operations.length === 0) throw new HttpError(400, 'empty-stage', 'At least one stage operation is required.');
          if (operations.length > 64) throw new HttpError(400, 'too-many-operations', 'Too many stage operations in one batch.');
          const state = engine.stageOperations(operations);
          sendJson(res, 200, { ok: true, state });
          return;
        }
        if (pathname === '/api/stage/mode' && req.method === 'POST') {
          const body = await readJsonBody(req);
          if (typeof body?.pluginId !== 'string' || typeof body?.mode !== 'string') {
            throw new HttpError(400, 'invalid-stage', 'pluginId and mode are required.');
          }
          const state = engine.setMode(body.pluginId, body.mode as PluginMode);
          sendJson(res, 200, { ok: true, state });
          return;
        }
        if (pathname === '/api/stage/tool' && req.method === 'POST') {
          const body = await readJsonBody(req);
          if (typeof body?.pluginId !== 'string' || typeof body?.toolName !== 'string' || typeof body?.enabled !== 'boolean') {
            throw new HttpError(400, 'invalid-stage', 'pluginId, toolName and enabled are required.');
          }
          const state = engine.setToolEnabled(body.pluginId, body.toolName, body.enabled);
          sendJson(res, 200, { ok: true, state });
          return;
        }
        if (pathname === '/api/stage/slim' && req.method === 'POST') {
          const state = engine.stageSlimPlan();
          sendJson(res, 200, { ok: true, state });
          return;
        }
        if (pathname === '/api/stage/reset' && req.method === 'POST') {
          const state = engine.resetStage();
          sendJson(res, 200, { ok: true, state });
          return;
        }
        if (pathname === '/api/apply' && req.method === 'POST') {
          const { state, result } = await engine.applyStage();
          sendJson(res, 200, { ok: result.application !== 'failed', state, result });
          return;
        }
        if (pathname === '/api/rollback' && req.method === 'POST') {
          const { state, result, undone } = await engine.rollbackLast();
          sendJson(res, 200, { ok: result.application !== 'failed', state, result, undone });
          return;
        }
        if (pathname === '/api/refresh' && req.method === 'POST') {
          const state = await engine.refresh();
          sendJson(res, 200, { ok: true, state });
          return;
        }
        throw new HttpError(404, 'not-found', 'Unknown API route.');
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'method-not-allowed', 'Method not allowed.');
      await serveStatic(pathname, req, res);
    } catch (error) {
      if (res.headersSent) { res.end(); return; }
      if (error instanceof HttpError) {
        sendJson(res, error.status, { ok: false, error: error.message, code: error.code });
        return;
      }
      if (error instanceof GravityError) {
        const status = error.code === 'nothing-staged' || error.code === 'nothing-to-undo' ? 409 : 400;
        sendJson(res, status, { ok: false, error: error.message, code: error.code });
        return;
      }
      const message = error instanceof Error ? error.message : 'Internal error';
      sendJson(res, 500, { ok: false, error: message, code: 'internal-error' });
    }
  });

  async function serveStatic(pathname: string, req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    let requested = pathname === '/' ? '/index.html' : pathname;
    try { requested = decodeURIComponent(requested); } catch { throw new HttpError(400, 'bad-path', 'Malformed path.'); }
    const absoluteRoot = path.resolve(webDir);
    const candidate = path.resolve(absoluteRoot, `.${requested}`);
    if (candidate !== absoluteRoot && !candidate.startsWith(absoluteRoot + path.sep)) {
      throw new HttpError(403, 'forbidden-path', 'Path escapes the web root.');
    }
    let file = candidate;
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      if (path.extname(requested)) throw new HttpError(404, 'not-found', 'Asset not found.');
      file = path.join(absoluteRoot, 'index.html');
      if (!fs.existsSync(file)) throw new HttpError(503, 'web-not-built', 'Gravity web assets are missing. Run npm run build first.');
    }
    const ext = path.extname(file).toLowerCase();
    const headers: Record<string, string> = {
      'Content-Type': MIME[ext] ?? 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
    };
    if (ext === '.html') {
      headers['Content-Security-Policy'] = [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        "connect-src 'self' ws: wss:",
        "base-uri 'none'",
        "frame-ancestors 'none'",
      ].join('; ');
    }
    const stat = fs.statSync(file);
    headers['Content-Length'] = String(stat.size);
    res.writeHead(200, headers);
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file).pipe(res);
  }

  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    try {
      const url = new URL(req.url ?? '/', `http://127.0.0.1:${actualPort}`);
      if (url.pathname !== '/ws') { socket.write('HTTP/1.1 404 Not Found\r\n\r\n'); socket.destroy(); return; }
      if (!checkHost(req) || !checkOrigin(req) || !validSession(req)) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws: WebSocket) => {
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  function send(ws: WebSocket, data: unknown): void {
    if (ws.readyState === 1) ws.send(JSON.stringify(data));
  }

  function broadcastState(state: GravityState): void {
    for (const client of wss.clients) send(client, { type: 'state', state });
  }

  wss.on('connection', (ws: WebSocket) => {
    (ws as any).isAlive = true;
    ws.on('pong', () => { (ws as any).isAlive = true; });
    send(ws, { type: 'hello', adapter: engine.getState().info.kind, updatedAt: new Date().toISOString() });
    send(ws, { type: 'state', state: engine.getState() });
    ws.on('message', (raw) => {
      try {
        const message = JSON.parse(String(raw));
        if (message?.type === 'ping') send(ws, { type: 'pong', at: Date.now() });
      } catch { /* ignore malformed client messages */ }
    });
    ws.on('error', () => { /* connection-level errors are non-fatal */ });
  });

  heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      const alive = (ws as any).isAlive;
      if (alive === false) { ws.terminate(); continue; }
      (ws as any).isAlive = false;
      try { ws.ping(); } catch { /* ignore */ }
    }
    // Expire stale sessions.
    const now = Date.now();
    for (const [sid, expiry] of sessions) if (expiry < now) sessions.delete(sid);
  }, 30_000);
  heartbeat.unref?.();

  const unsubscribe = engine.subscribe((state) => broadcastState(state));

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => { server.off('error', reject); resolve(); });
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Unable to determine listening port.');
  actualPort = address.port;
  const url = `http://127.0.0.1:${actualPort}`;
  const launchUrl = `${url}/#t=${encodeURIComponent(token)}`;

  if (options.descriptorPath) {
    try {
      fs.mkdirSync(path.dirname(options.descriptorPath), { recursive: true });
      const payload = {
        version: 1,
        url,
        launchUrl,
        port: actualPort,
        pid: process.pid,
        startedAt: new Date().toISOString(),
        adapter: engine.getState().info.kind,
      };
      fs.writeFileSync(options.descriptorPath, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
    } catch (error) {
      if (!options.quiet) console.warn(`[gravity] Could not write runtime descriptor: ${(error as Error).message}`);
    }
  }

  if (options.open) {
    const opened = await openInBrowser(launchUrl);
    if (!opened && !options.quiet) console.warn('[gravity] Could not open the browser automatically.');
  }
  options.onReady?.({ url, launchUrl, port: actualPort });

  async function close(): Promise<void> {
    if (closed) return;
    closed = true;
    if (heartbeat) clearInterval(heartbeat);
    unsubscribe();
    for (const client of wss.clients) { try { client.close(1001, 'server shutting down'); } catch { /* ignore */ } }
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (options.descriptorPath) {
      try {
        const current = JSON.parse(fs.readFileSync(options.descriptorPath, 'utf8'));
        // A hot reload can start the replacement server before this instance
        // finishes disposing. Only remove the descriptor this instance wrote.
        if (current.pid === process.pid && current.port === actualPort) fs.rmSync(options.descriptorPath, { force: true });
      } catch { /* ignore */ }
    }
    await engine.close?.();
  }

  return { url, launchUrl, port: actualPort, close };
}
