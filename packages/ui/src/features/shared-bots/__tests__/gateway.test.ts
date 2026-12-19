import { afterEach, describe, expect, it, vi } from 'vitest';
import { botOrigin } from '../endpoint';
import { connectBot } from '../gateway';

const ORIGIN = 'https://bot-626f745f31.workers.example.test';
const later = () => new Date(Date.now() + 5 * 60_000).toISOString();

function cloud(...tickets: string[]) {
  const queue = [...tickets];
  return {
    access: vi.fn(async (botId: string) => ({ botId, ticket: queue.shift()!, expiresAt: later() })),
    release: vi.fn(async () => null),
  };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

afterEach(() => vi.useRealTimers());

describe('botOrigin', () => {
  const domain = 'workers.example.test';
  it('uses the loopback fixture in the localhost renderer even with production React', () => {
    const env = { DEV: false, MODE: 'development', VITE_MAINFRAME_TEST_BOTS: '{"bot_1":4100}' };
    try {
      vi.stubGlobal('location', { hostname: 'localhost' });
      expect(botOrigin('bot_1', env)).toBe('http://127.0.0.1:4100');
      vi.stubGlobal('location', { hostname: 'other.example' });
      expect(() => botOrigin('bot_1', env)).toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    ['production host from the UTF-8 hex of the ID', 'bot_1', { VITE_MAINFRAME_WORKER_DOMAIN: domain }, ORIGIN],
    ['non-ASCII IDs stay lowercase hex', 'é', { VITE_MAINFRAME_WORKER_DOMAIN: domain }, `https://bot-c3a9.${domain}`],
    [
      'test mapping only in development',
      'bot_1',
      { DEV: true, VITE_MAINFRAME_TEST_BOTS: '{"bot_1":4100}', VITE_MAINFRAME_WORKER_DOMAIN: domain },
      'http://127.0.0.1:4100',
    ],
    [
      'production ignores the test mapping',
      'bot_1',
      { DEV: false, VITE_MAINFRAME_TEST_BOTS: '{"bot_1":4100}', VITE_MAINFRAME_WORKER_DOMAIN: domain },
      ORIGIN,
    ],
  ])('%s', (_name, id, env, expected) => {
    expect(botOrigin(id, env)).toBe(expected);
  });

  it.each([
    ['an unmapped bot in a development test mapping', { DEV: true, VITE_MAINFRAME_TEST_BOTS: '{"other":4100}' }],
    ['a build without a worker domain', { VITE_MAINFRAME_WORKER_DOMAIN: undefined }],
    ['a domain with a path', { VITE_MAINFRAME_WORKER_DOMAIN: 'example.test/evil' }],
  ])('refuses %s instead of falling back', (_name, env) => {
    expect(() => botOrigin('bot_1', { VITE_MAINFRAME_WORKER_DOMAIN: 'workers.example.test', ...env })).toThrow();
  });
});

describe('connectBot', () => {
  it('reads a session with an in-memory ticket and no ambient credentials', async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      json(200, {
        data: {
          id: 's1',
          membershipId: 'olivia',
          kind: 'direct',
          updatedAt: '2026-12-19T10:00:00Z',
          running: true,
          rows: [{ role: 'user', text: 'Landing page?', complete: true }],
        },
      }),
    );
    const link = connectBot(cloud('t1'), 'bot_1', ORIGIN, fetcher);
    const session = await link.session('s/1');
    expect(session.rows).toEqual([{ id: '0', role: 'user', text: 'Landing page?', complete: true }]);
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe(`${ORIGIN}/shared-bot/sessions/s%2F1`);
    expect(init).toMatchObject({ credentials: 'omit', redirect: 'error', headers: { Authorization: 'Bearer t1' } });
  });

  it('refreshes a refused ticket once, then releases the held ticket on close', async () => {
    const api = cloud('old', 'new');
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(json(401, { code: 'inactive', error: 'Expired' }))
      .mockResolvedValueOnce(json(200, { data: [] }));
    const link = connectBot(api, 'bot_1', ORIGIN, fetcher);
    await expect(link.sessions()).resolves.toEqual([]);
    expect(fetcher.mock.calls.map(([, init]) => (init?.headers as Record<string, string>).Authorization)).toEqual([
      'Bearer old',
      'Bearer new',
    ]);
    expect(api.release).toHaveBeenCalledWith('bot_1', 'old');
    link.close();
    expect(api.release).toHaveBeenLastCalledWith('bot_1', 'new');
  });

  it('reports lost access when a fresh ticket is also refused', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => json(403, { code: 'forbidden', error: 'No access' }));
    const link = connectBot(cloud('a', 'b'), 'bot_1', ORIGIN, fetcher);
    await expect(link.sessions()).rejects.toMatchObject({ status: 403 });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('replays a message with the same request ID after a dropped connection', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('Network down'))
      .mockResolvedValueOnce(json(200, { data: { id: 's9' } }));
    const link = connectBot(cloud('t1'), 'bot_1', ORIGIN, fetcher);
    const message = { kind: 'consult' as const, requestId: 'req-1', question: 'Hero copy?' };
    await expect(link.send(message)).resolves.toEqual({ id: 's9' });
    const bodies = fetcher.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));
    expect(bodies).toEqual([message, message]);
  });

  it('asks Cloud for a new ticket once the held one is near expiry', async () => {
    vi.useFakeTimers();
    const api = cloud('t1', 't2');
    const fetcher = vi.fn<typeof fetch>(async () => json(200, { data: [] }));
    const link = connectBot(api, 'bot_1', ORIGIN, fetcher);
    await link.sessions();
    await link.sessions();
    vi.advanceTimersByTime(4.6 * 60_000);
    await link.sessions();
    expect(api.access).toHaveBeenCalledTimes(2);
    expect(api.release).toHaveBeenCalledWith('bot_1', 't1');
  });

  it('rejects an unreadable snapshot', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => json(200, { data: [{ id: 's1', kind: 'group' }] }));
    await expect(connectBot(cloud('t1'), 'bot_1', ORIGIN, fetcher).sessions()).rejects.toThrow(/unreadable/);
  });
});
