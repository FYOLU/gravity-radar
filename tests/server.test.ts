import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { GravityEngine } from '../src-core/engine';
import { MockAdapter } from '../src-core/adapters/mock';
import { startGravityServer, type GravityServerHandle } from '../src-server/server';

let dir = '';
let handle: GravityServerHandle | undefined;

afterEach(async () => {
  try { await handle?.close(); } catch { /* ignore */ }
  handle = undefined;
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

async function boot() {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gravity-server-'));
  const webDir = path.join(dir, 'web');
  fs.mkdirSync(path.join(webDir, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(webDir, 'index.html'), '<!doctype html><html><body><div id="root">Gravity test harness</div></body></html>', 'utf8');
  fs.writeFileSync(path.join(webDir, 'assets', 'app.js'), 'console.log("gravity")', 'utf8');
  const stateFile = path.join(dir, 'mock-state.json');
  const adapter = new MockAdapter({ stateFile, contextWindow: 64_000 });
  const engine = new GravityEngine({ adapter, dataDir: dir });
  await engine.init();
  handle = await startGravityServer({
    engine, webDir, port: 0, open: false, quiet: true,
    descriptorPath: path.join(dir, 'runtime.json'),
  });
  const parsed = new URL(handle.launchUrl);
  const token = new URLSearchParams(parsed.hash.slice(1)).get('t')!;
  return { url: handle.url, launchUrl: handle.launchUrl, token, stateFile };
}

async function authenticate(url: string, token: string): Promise<string> {
  const res = await fetch(`${url}/api/auth`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify({ token }),
  });
  expect(res.status).toBe(200);
  const setCookie = res.headers.getSetCookie?.() ?? [res.headers.get('set-cookie') ?? ''];
  expect(setCookie[0]).toContain('HttpOnly');
  expect(setCookie[0]).toContain('SameSite=Strict');
  return setCookie[0].split(';')[0];
}

describe('Gravity local HTTP + WebSocket service', () => {
  it('binds loopback, serves the SPA and writes a protected runtime descriptor', async () => {
    const { url, launchUrl, stateFile } = await boot();
    expect(url.startsWith('http://127.0.0.1:')).toBe(true);
    expect(launchUrl).toContain('/#t=');
    const index = await fetch(`${url}/`);
    expect(index.status).toBe(200);
    expect(await index.text()).toContain('Gravity test harness');
    expect(index.headers.get('content-security-policy')).toContain("default-src 'self'");
    const asset = await fetch(`${url}/assets/app.js`);
    expect(asset.status).toBe(200);
    expect(await asset.text()).toContain('gravity');
    const descriptor = JSON.parse(fs.readFileSync(path.join(dir, 'runtime.json'), 'utf8'));
    expect(descriptor.url).toBe(url);
    expect(descriptor.pid).toBe(process.pid);
    expect(fs.existsSync(stateFile)).toBe(false);
  });

  it('keeps a newer runtime descriptor written by a replacement instance', async () => {
    await boot();
    const descriptorPath = path.join(dir, 'runtime.json');
    const current = JSON.parse(fs.readFileSync(descriptorPath, 'utf8'));
    fs.writeFileSync(descriptorPath, JSON.stringify({ ...current, port: current.port + 1, url: 'http://127.0.0.1:1' }, null, 2));
    await handle?.close();
    handle = undefined;
    expect(fs.existsSync(descriptorPath)).toBe(true);
  });

  it('removes its own runtime descriptor on a normal close', async () => {
    await boot();
    const descriptorPath = path.join(dir, 'runtime.json');
    await handle?.close();
    handle = undefined;
    expect(fs.existsSync(descriptorPath)).toBe(false);
  });

  it('rejects missing, malformed and wrong credentials; requires a matching Origin for mutations', async () => {
    const { url, token } = await boot();
    expect((await fetch(`${url}/api/state`)).status).toBe(401);
    expect((await fetch(`${url}/api/auth`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: url }, body: JSON.stringify({ token: 'wrong-token' }) })).status).toBe(401);
    expect((await fetch(`${url}/api/auth`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://evil.example' }, body: JSON.stringify({ token }) })).status).toBe(403);
    const cookie = await authenticate(url, token);
    const noOrigin = await fetch(`${url}/api/stage/mode`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify({ pluginId: 'code-surgeon', mode: 'dormant' }) });
    // A non-browser client without Origin may still call the API if it already holds the HttpOnly cookie.
    expect(noOrigin.status).toBe(200);
    const badOrigin = await fetch(`${url}/api/stage/mode`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie, Origin: 'http://evil.example' }, body: JSON.stringify({ pluginId: 'web-scout', mode: 'dormant' }) });
    expect(badOrigin.status).toBe(403);
  });

  it('streams state over an authenticated WebSocket', async () => {
    const { url, token } = await boot();
    const cookie = await authenticate(url, token);
    const wsUrl = `${url.replace('http://', 'ws://')}/ws`;
    const messages: any[] = [];
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl, { headers: { Cookie: cookie, Origin: url } });
      ws.on('message', (raw) => {
        const message = JSON.parse(String(raw));
        messages.push(message);
        if (message.type === 'state') { ws.close(); }
      });
      ws.on('error', reject);
      ws.on('close', () => resolve());
      setTimeout(() => reject(new Error('websocket timeout')), 4000);
    });
    expect(messages[0].type).toBe('hello');
    expect(messages[0].adapter).toBe('mock');
    const stateMessage = messages.find((message) => message.type === 'state');
    expect(stateMessage.state.plugins).toHaveLength(16);
    expect(stateMessage.state.totals.injectedTokens).toBe(9225);

    // Without the session cookie the upgrade must fail.
    await new Promise<void>((resolve) => {
      const ws = new WebSocket(wsUrl, { headers: { Origin: url } });
      ws.on('unexpected-response', () => resolve());
      ws.on('open', () => { ws.close(); throw new Error('unauthenticated websocket connected'); });
      ws.on('error', () => resolve());
      setTimeout(() => resolve(), 1500);
    });
  });

  it('runs stage → apply → rollback through REST with backups and broadcasts state', async () => {
    const { url, token, stateFile } = await boot();
    const cookie = await authenticate(url, token);
    const headers = { 'Content-Type': 'application/json', Cookie: cookie, Origin: url };
    const wsUrl = `${url.replace('http://', 'ws://')}/ws`;
    const wsMessages: any[] = [];
    const ws = new WebSocket(wsUrl, { headers: { Cookie: cookie, Origin: url } });
    ws.on('message', (raw) => wsMessages.push(JSON.parse(String(raw))));
    await new Promise<void>((resolve, reject) => { ws.on('open', () => resolve()); ws.on('error', reject); });
    await new Promise((resolve) => setTimeout(resolve, 80));

    const stageRes = await fetch(`${url}/api/stage/mode`, { method: 'POST', headers, body: JSON.stringify({ pluginId: 'code-surgeon', mode: 'dormant' }) });
    expect(stageRes.status).toBe(200);
    const staged = await stageRes.json();
    expect(staged.state.stagedCount).toBe(1);
    expect(staged.state.totals.stagedDelta).toBeLessThan(0);
    expect(fs.existsSync(stateFile)).toBe(false);

    const applyRes = await fetch(`${url}/api/apply`, { method: 'POST', headers, body: '{}' });
    expect(applyRes.status).toBe(200);
    const applied = await applyRes.json();
    expect(applied.ok).toBe(true);
    expect(applied.result.application).toBe('applied');
    expect(applied.state.stagedCount).toBe(0);
    expect(applied.state.lastChange.backupDir).toBeTruthy();
    expect(fs.existsSync(path.join(applied.result.backupDir, 'mock-state.json'))).toBe(true);
    expect(fs.existsSync(stateFile)).toBe(true);

    const rolledRes = await fetch(`${url}/api/rollback`, { method: 'POST', headers, body: '{}' });
    expect(rolledRes.status).toBe(200);
    const rolled = await rolledRes.json();
    expect(rolled.ok).toBe(true);
    expect(rolled.state.totals.injectedTokens).toBe(9225);
    expect(rolled.state.lastChange).toBeNull();
    expect(rolled.result.backupDir).toContain('backups');
    expect(JSON.parse(fs.readFileSync(stateFile, 'utf8')).plugins.find((p: any) => p.id === 'code-surgeon').mode).toBe('core');

    // Give the WebSocket a beat to flush the broadcast frames.
    await new Promise((resolve) => setTimeout(resolve, 120));
    ws.close();
    const stateFrames = wsMessages.filter((message) => message.type === 'state');
    expect(stateFrames.length).toBeGreaterThanOrEqual(4);
    expect(stateFrames.some((frame) => frame.state.stagedCount === 1)).toBe(true);
    expect(stateFrames.some((frame) => frame.state.stagedCount === 0 && frame.state.totals.injectedTokens === 8347)).toBe(true);
    expect(stateFrames[stateFrames.length - 1].state.totals.injectedTokens).toBe(9225);
  });

  it('returns structured errors for unknown plugins and invalid payloads', async () => {
    const { url, token } = await boot();
    const cookie = await authenticate(url, token);
    const headers = { 'Content-Type': 'application/json', Cookie: cookie, Origin: url };
    const missing = await fetch(`${url}/api/stage/mode`, { method: 'POST', headers, body: JSON.stringify({ pluginId: 'nope', mode: 'dormant' }) });
    expect(missing.status).toBe(400);
    expect((await missing.json()).error).toContain('找不到插件');
    const invalid = await fetch(`${url}/api/stage/mode`, { method: 'POST', headers, body: JSON.stringify({ pluginId: 'file-atlas', mode: 'warp' }) });
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).code).toBe('invalid-mode');
    const nothing = await fetch(`${url}/api/apply`, { method: 'POST', headers, body: '{}' });
    expect(nothing.status).toBe(409);
    expect((await nothing.json()).code).toBe('nothing-staged');
    const badJson = await fetch(`${url}/api/stage/mode`, { method: 'POST', headers, body: '{not json' });
    expect(badJson.status).toBe(400);
    expect((await badJson.json()).code).toBe('invalid-json');
    expect((await fetch(`${url}/api/nope`, { headers: { Cookie: cookie } })).status).toBe(404);
  });
});
