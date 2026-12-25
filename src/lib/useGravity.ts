import { useCallback, useEffect, useRef, useState } from 'react';
import type { GravityState, PluginMode, StageOperation } from '../../src-core/types';

export type GravityStatus = 'connecting' | 'ready' | 'unauthorized' | 'error';

export interface GravityActions {
  stageMode: (pluginId: string, mode: PluginMode) => Promise<void>;
  stageMany: (operations: StageOperation[]) => Promise<void>;
  stageTool: (pluginId: string, toolName: string, enabled: boolean) => Promise<void>;
  stageSlim: () => Promise<void>;
  resetStage: () => Promise<void>;
  apply: () => Promise<any>;
  rollback: () => Promise<any>;
  refresh: () => Promise<void>;
}

/**
 * How the hook reaches the Gravity engine.
 *
 * The standalone page uses the defaults: same-origin paths against Gravity's
 * own loopback server and a WebSocket for live state. The in-DSH sidebar panel
 * passes an `apiBase` and `poll` because its routes live below DSH's `/api`
 * and the panel has no WebSocket of its own.
 */
export interface GravityTransportOptions {
  /** Prefix for API paths. `''` in the standalone page. */
  apiBase?: string;
  /** Poll the state endpoint instead of opening the WebSocket. */
  poll?: boolean;
  /** Poll interval in milliseconds (default 2000). */
  pollMs?: number;
}

class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export function useGravity(options: GravityTransportOptions = {}) {
  const apiBase = options.apiBase ?? '';
  const poll = options.poll === true;
  const pollMs = options.pollMs ?? 2000;
  const [state, setState] = useState<GravityState | null>(null);
  const [status, setStatus] = useState<GravityStatus>('connecting');
  const [error, setError] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const mountedRef = useRef(true);

  const request = useCallback(async (path: string, init?: RequestInit): Promise<any> => {
    let res: Response;
    try {
      res = await fetch(`${apiBase}${path}`, {
        credentials: 'same-origin',
        ...init,
        headers: {
          ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
          ...(init?.headers ?? {}),
        },
      });
    } catch {
      throw new ApiError('无法连接 Gravity 本地服务，请确认终端中的服务仍在运行。', 0);
    }
    let json: any = null;
    try { json = await res.json(); } catch { /* non-JSON error body */ }
    if (!res.ok) {
      if (res.status === 401) setStatus('unauthorized');
      throw new ApiError(json?.error ?? `请求失败（HTTP ${res.status}）`, res.status, json?.code);
    }
    return json;
  }, [apiBase]);

  const applyJson = useCallback((json: any) => {
    if (json?.state && mountedRef.current) setState(json.state as GravityState);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;

    if (poll) {
      const load = async () => {
        try {
          const res = await fetch(`${apiBase}/state`, { credentials: 'same-origin' });
          if (cancelled) return;
          if (res.status === 401) {
            setStatus('unauthorized');
            setError('Gravity 面板未获授权，请重新启用 gravity-radar 插件。');
            return;
          }
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const json = await res.json();
          if (cancelled) return;
          setState(json.state as GravityState);
          setStatus('ready');
          setError(null);
        } catch (err) {
          if (cancelled) return;
          setStatus('error');
          setError(err instanceof Error ? err.message : '无法连接 Gravity 服务');
        }
      };
      void load();
      const timer = setInterval(() => { void load(); }, Math.max(500, pollMs));
      return () => {
        cancelled = true;
        mountedRef.current = false;
        clearInterval(timer);
      };
    }

    const connect = () => {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;
      ws.onopen = () => {
        if (cancelled) return;
        attempt = 0;
        setStatus('ready');
        setError(null);
      };
      ws.onmessage = (event) => {
        if (cancelled) return;
        try {
          const message = JSON.parse(String(event.data));
          if (message?.type === 'state' && message.state) {
            setState(message.state as GravityState);
            setStatus('ready');
          }
        } catch { /* ignore malformed frames */ }
      };
      ws.onerror = () => { /* close handler owns reconnection */ };
      ws.onclose = () => {
        if (cancelled) return;
        setStatus((current) => current === 'unauthorized' ? current : 'connecting');
        const delay = Math.min(5000, 700 + attempt * 800);
        attempt += 1;
        reconnectTimer = setTimeout(async () => {
          if (cancelled) return;
          try {
            const res = await fetch('/api/state', { credentials: 'same-origin' });
            if (res.status === 401) {
              setStatus('unauthorized');
              return;
            }
            if (res.ok) {
              const json = await res.json();
              if (!cancelled) { setState(json.state); setStatus('ready'); connect(); }
            } else {
              connect();
            }
          } catch {
            connect();
          }
        }, delay);
      };
    };

    const boot = async () => {
      try {
        let token: string | null = null;
        try {
          const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
          token = params.get('t');
        } catch { token = null; }
        if (token) {
          const auth = await fetch('/api/auth', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token }),
          });
          if (!auth.ok) {
            if (cancelled) return;
            setStatus('unauthorized');
            setError('启动令牌无效或已失效。请从终端重新运行 gravity 并打开新的本地链接。');
            return;
          }
          // Remove the one-time token from the address bar once exchanged for an HttpOnly cookie.
          window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
        }
        const res = await fetch('/api/state', { credentials: 'same-origin' });
        if (res.status === 401) {
          if (cancelled) return;
          setStatus('unauthorized');
          setError('此星图需要一个有效的本地会话。请运行 gravity 由启动器打开页面，或重新启用 DSH 中的 Gravity 插件。');
          return;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (cancelled) return;
        setState(json.state as GravityState);
        setStatus('ready');
        connect();
      } catch (err) {
        if (cancelled) return;
        setStatus('error');
        setError(err instanceof Error ? err.message : '无法连接 Gravity 本地服务');
      }
    };

    void boot();
    return () => {
      cancelled = true;
      mountedRef.current = false;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      try { wsRef.current?.close(); } catch { /* ignore */ }
    };
  }, [apiBase, poll, pollMs]);

  const stageMode = useCallback(async (pluginId: string, mode: PluginMode) => {
    const json = await request('/api/stage/mode', { method: 'POST', body: JSON.stringify({ pluginId, mode }) });
    applyJson(json);
  }, [request, applyJson]);

  const stageTool = useCallback(async (pluginId: string, toolName: string, enabled: boolean) => {
    const json = await request('/api/stage/tool', { method: 'POST', body: JSON.stringify({ pluginId, toolName, enabled }) });
    applyJson(json);
  }, [request, applyJson]);

  const stageMany = useCallback(async (operations: StageOperation[]) => {
    const json = await request('/api/stage', { method: 'POST', body: JSON.stringify({ operations }) });
    applyJson(json);
  }, [request, applyJson]);

  const stageSlim = useCallback(async () => {
    const json = await request('/api/stage/slim', { method: 'POST', body: '{}' });
    applyJson(json);
  }, [request, applyJson]);

  const resetStage = useCallback(async () => {
    const json = await request('/api/stage/reset', { method: 'POST', body: '{}' });
    applyJson(json);
  }, [request, applyJson]);

  const apply = useCallback(async () => {
    const json = await request('/api/apply', { method: 'POST', body: '{}' });
    applyJson(json);
    return json;
  }, [request, applyJson]);

  const rollback = useCallback(async () => {
    const json = await request('/api/rollback', { method: 'POST', body: '{}' });
    applyJson(json);
    return json;
  }, [request, applyJson]);

  const refresh = useCallback(async () => {
    const json = await request('/api/refresh', { method: 'POST', body: '{}' });
    applyJson(json);
  }, [request, applyJson]);

  return {
    state, status, error,
    actions: { stageMode, stageMany, stageTool, stageSlim, resetStage, apply, rollback, refresh } as GravityActions,
  };
}
