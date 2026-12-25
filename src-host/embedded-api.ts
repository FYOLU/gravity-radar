import type { GravityEngine } from '../src-core/engine';
import { GravityError } from '../src-core/engine';
import type { PluginMode, StageOperation } from '../src-core/types';

/**
 * The Host-side API that powers the in-DSH sidebar panel.
 *
 * The standalone Web page talks to Gravity's own loopback HTTP server
 * (`src-server/server.ts`). Inside DSH there is no separate origin to talk to:
 * the panel runs in the DSH Web page and reaches the Host over the exact
 * `/api/...` fetch routes that `ctx.connection.fetch` owns. This module keeps
 * that surface small and structurally identical to the standalone API so both
 * frontends can share the same `useGravity` client hook.
 */

export type GravityFetchMethod = 'GET' | 'HEAD' | 'POST';

export interface GravityFetchRoute {
  path: string;
  methods: GravityFetchMethod[];
  requestBody: 'buffered' | 'streaming';
  fetch: (request: Request) => Promise<Response>;
}

export const GRAVITY_API_PREFIX = '/api/gravity';

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readBody(request: Request): Promise<Record<string, any>> {
  const text = await request.text();
  if (!text) return {};
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed)) throw new SyntaxError('Request body must be a JSON object.');
  return parsed;
}

/**
 * Build the exact fetch routes for the embedded panel against one engine.
 * The route objects are what `ctx.connection.fetch.register(route)` accepts.
 */
export function createGravityFetchRoutes(engine: GravityEngine): GravityFetchRoute[] {
  const routes: Array<{ path: string; method: GravityFetchMethod; handle: (body: Record<string, any>) => Promise<unknown> | unknown }> = [
    {
      path: '/state',
      method: 'GET',
      handle: () => ({ ok: true, state: engine.getState() }),
    },
    {
      path: '/stage',
      method: 'POST',
      handle: (body) => {
        const operations: StageOperation[] = Array.isArray(body.operations) ? body.operations as StageOperation[] : [];
        if (operations.length === 0) {
          return answer(400, { ok: false, error: 'At least one stage operation is required.', code: 'empty-stage' });
        }
        if (operations.length > 64) {
          return answer(400, { ok: false, error: 'Too many stage operations in one batch.', code: 'too-many-operations' });
        }
        return { ok: true, state: engine.stageOperations(operations) };
      },
    },
    {
      path: '/stage/mode',
      method: 'POST',
      handle: (body) => {
        if (typeof body.pluginId !== 'string' || typeof body.mode !== 'string') {
          return answer(400, { ok: false, error: 'pluginId and mode are required.', code: 'invalid-stage' });
        }
        return { ok: true, state: engine.setMode(body.pluginId, body.mode as PluginMode) };
      },
    },
    {
      path: '/stage/tool',
      method: 'POST',
      handle: (body) => {
        if (typeof body.pluginId !== 'string' || typeof body.toolName !== 'string' || typeof body.enabled !== 'boolean') {
          return answer(400, { ok: false, error: 'pluginId, toolName and enabled are required.', code: 'invalid-stage' });
        }
        return { ok: true, state: engine.setToolEnabled(body.pluginId, body.toolName, body.enabled) };
      },
    },
    {
      path: '/stage/slim',
      method: 'POST',
      handle: () => ({ ok: true, state: engine.stageSlimPlan() }),
    },
    {
      path: '/stage/reset',
      method: 'POST',
      handle: () => ({ ok: true, state: engine.resetStage() }),
    },
    {
      path: '/apply',
      method: 'POST',
      handle: async () => {
        const { state, result } = await engine.applyStage();
        return { ok: result.application !== 'failed', state, result };
      },
    },
    {
      path: '/rollback',
      method: 'POST',
      handle: async () => {
        const { state, result, undone } = await engine.rollbackLast();
        return { ok: result.application !== 'failed', state, result, undone };
      },
    },
    {
      path: '/refresh',
      method: 'POST',
      handle: async () => ({ ok: true, state: await engine.refresh() }),
    },
  ];

  return routes.map(({ path, method, handle }) => ({
    path: `${GRAVITY_API_PREFIX}${path}`,
    methods: [method],
    requestBody: 'buffered' as const,
    fetch: async (request: Request): Promise<Response> => {
      try {
        let body: Record<string, any> = {};
        if (method === 'POST') {
          try {
            body = await readBody(request);
          } catch {
            return answer(400, { ok: false, error: 'Request body must be valid JSON.', code: 'invalid-json' });
          }
        }
        const result = await handle(body);
        if (result instanceof Response) return result;
        return answer(200, result);
      } catch (error) {
        if (error instanceof GravityError) {
          const status = error.code === 'nothing-staged' || error.code === 'nothing-to-undo' ? 409 : 400;
          return answer(status, { ok: false, error: error.message, code: error.code });
        }
        const message = error instanceof Error ? error.message : 'Internal error';
        return answer(500, { ok: false, error: message, code: 'internal-error' });
      }
    },
  }));
}
