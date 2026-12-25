import { describe, expect, it, vi } from 'vitest';
import { GravityError } from '../src-core/engine';
import { createGravityFetchRoutes } from '../src-host/embedded-api';

function fakeEngine(overrides: Record<string, any> = {}): any {
  return {
    getState: () => ({ info: { kind: 'dsh' }, plugins: [], conflicts: [], suggestions: [], stagedCount: 0 }),
    setMode: vi.fn(() => ({ info: { kind: 'dsh' }, plugins: [], conflicts: [], suggestions: [], stagedCount: 1 })),
    setToolEnabled: vi.fn(() => ({ stagedCount: 1 })),
    stageOperations: vi.fn(() => ({ stagedCount: 1 })),
    stageSlimPlan: vi.fn(() => ({ stagedCount: 1 })),
    resetStage: vi.fn(() => ({ stagedCount: 0 })),
    applyStage: vi.fn(async () => ({ state: { stagedCount: 0 }, result: { application: 'applied', summary: 'ok' } })),
    rollbackLast: vi.fn(async () => ({ state: { stagedCount: 0 }, result: { application: 'applied', summary: 'undo' }, undone: { id: 'j1' } })),
    refresh: vi.fn(async () => ({ refreshed: true })),
    ...overrides,
  };
}

function route(engine: any, path: string) {
  const found = createGravityFetchRoutes(engine).find((candidate) => candidate.path === path);
  if (!found) throw new Error(`missing route ${path}`);
  return found;
}

describe('embedded sidebar API routes', () => {
  it('exposes the whole panel API below /api/gravity', () => {
    const routes = createGravityFetchRoutes(fakeEngine());
    const paths = routes.map((entry) => entry.path).sort();
    expect(paths).toEqual([
      '/api/gravity/apply',
      '/api/gravity/refresh',
      '/api/gravity/rollback',
      '/api/gravity/stage',
      '/api/gravity/stage/mode',
      '/api/gravity/stage/reset',
      '/api/gravity/stage/slim',
      '/api/gravity/stage/tool',
      '/api/gravity/state',
    ]);
    for (const entry of routes) expect(entry.requestBody).toBe('buffered');
  });

  it('answers GET /api/gravity/state with the engine state', async () => {
    const engine = fakeEngine();
    const response = await route(engine, '/api/gravity/state').fetch(new Request('http://dsh/api/gravity/state'));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(await response.json()).toEqual({ ok: true, state: engine.getState() });
  });

  it('stages a mode change from a POST body', async () => {
    const engine = fakeEngine();
    const response = await route(engine, '/api/gravity/stage/mode').fetch(new Request('http://dsh/api/gravity/stage/mode', {
      method: 'POST',
      body: JSON.stringify({ pluginId: 'p1', mode: 'dormant' }),
    }));
    expect(response.status).toBe(200);
    expect(engine.setMode).toHaveBeenCalledWith('p1', 'dormant');
    expect((await response.json()).ok).toBe(true);
  });

  it('rejects invalid stage bodies and turns GravityError into a 4xx reply', async () => {
    const engine = fakeEngine({ setMode: vi.fn(() => { throw new GravityError('invalid-mode', 'bad mode'); }) });
    const invalid = await route(engine, '/api/gravity/stage/mode').fetch(new Request('http://dsh/api/gravity/stage/mode', { method: 'POST', body: '{}' }));
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).code).toBe('invalid-stage');
    const rejected = await route(engine, '/api/gravity/stage/mode').fetch(new Request('http://dsh/api/gravity/stage/mode', {
      method: 'POST', body: JSON.stringify({ pluginId: 'p1', mode: 'nope' }),
    }));
    expect(rejected.status).toBe(400);
    expect((await rejected.json()).code).toBe('invalid-mode');
  });

  it('maps nothing-to-undo to 409 and apply failure to ok:false', async () => {
    const engine = fakeEngine({
      rollbackLast: vi.fn(async () => { throw new GravityError('nothing-to-undo', 'nothing'); }),
      applyStage: vi.fn(async () => ({ state: {}, result: { application: 'failed', summary: 'no' } })),
    });
    const rollback = await route(engine, '/api/gravity/rollback').fetch(new Request('http://dsh/api/gravity/rollback', { method: 'POST', body: '{}' }));
    expect(rollback.status).toBe(409);
    const applied = await route(engine, '/api/gravity/apply').fetch(new Request('http://dsh/api/gravity/apply', { method: 'POST', body: '{}' }));
    expect((await applied.json()).ok).toBe(false);
  });

  it('rejects malformed JSON without calling the engine', async () => {
    const engine = fakeEngine();
    const response = await route(engine, '/api/gravity/stage').fetch(new Request('http://dsh/api/gravity/stage', { method: 'POST', body: '{not-json' }));
    expect(response.status).toBe(400);
    expect((await response.json()).code).toBe('invalid-json');
    expect(engine.stageOperations).not.toHaveBeenCalled();
  });
});
