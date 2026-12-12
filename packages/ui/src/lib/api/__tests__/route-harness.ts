import { afterEach, beforeEach, expect, it, vi, type Mock } from 'vitest';
import { setActiveDaemon } from '../../daemon/active-daemon';

export const PORT = 31415;
export const BASE = `http://127.0.0.1:${PORT}`;
export const LOCAL_DAEMON = { id: 'local', kind: 'local', label: 'Local', baseUrl: BASE, token: null } as const;

export const GET = { method: 'GET' };
export const POST = { method: 'POST' };
export const DELETE = { method: 'DELETE' };
export const PLUGIN_DELETE = { method: 'DELETE', headers: {} };
export const send = (method: string, body: unknown) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export function withLocalDaemon(): void {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    setActiveDaemon({ ...LOCAL_DAEMON });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    setActiveDaemon({ ...LOCAL_DAEMON });
  });
}

export function fetchMock(): Mock {
  return fetch as unknown as Mock;
}

export function reply(body: unknown, status = 200): Mock {
  const fn = vi.fn().mockResolvedValue({ ok: status < 400, status, json: () => Promise.resolve(body) });
  vi.stubGlobal('fetch', fn);
  return fn;
}

export function calledUrl(index = 0): string {
  return fetchMock().mock.calls[index]?.[0] as string;
}

export interface RouteCase {
  name: string;
  call: () => Promise<unknown>;
  url: string;
  init: object;
  /** Envelope `data` (or the raw body with `raw`); omitted means an empty `{ success: true }`. */
  data?: unknown;
  raw?: boolean;
  /** Defaults to `data`. */
  result?: unknown;
}

export function itSendsRoutes(cases: RouteCase[]): void {
  it.each(cases)('$name', async (c) => {
    const body = c.raw ? c.data : c.data === undefined ? { success: true } : { success: true, data: c.data };
    reply(body);
    const out = await c.call();
    expect(fetch).toHaveBeenCalledExactlyOnceWith(`${BASE}${c.url}`, c.init);
    expect(out).toEqual('result' in c ? c.result : c.data);
  });
}
