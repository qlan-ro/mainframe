import { afterEach, describe, expect, it, vi } from 'vitest';
import { poller, type SessionState } from '@qlan-ro/mainframe-client-core/api/shared-bot-poller';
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
    ['production host under the worker domain', 'bot_1', { VITE_MAINFRAME_WORKER_DOMAIN: domain }, ORIGIN],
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
  ])('refuses %s instead of falling back', (_name, env) => {
    expect(() => botOrigin('bot_1', { VITE_MAINFRAME_WORKER_DOMAIN: 'workers.example.test', ...env })).toThrow();
  });
});

describe('connectBot', () => {
  it('sends with an in-memory ticket and no ambient credentials', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => json(200, { data: [] }));
    await connectBot(cloud('t1'), 'bot_1', ORIGIN, fetcher).sessions();
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe(`${ORIGIN}/shared-bot/sessions`);
    expect(init).toMatchObject({ credentials: 'omit', redirect: 'error', headers: { Authorization: 'Bearer t1' } });
  });
});

describe('connectBot timeouts', () => {
  afterEach(() => vi.useRealTimers());

  function hanging(signal: AbortSignal) {
    return new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
  }

  it('gives up on a reply body that never finishes and shows the session offline', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn<typeof fetch>(
      async (_url, init) => ({ status: 200, json: () => hanging(init!.signal!) }) as unknown as Response,
    );
    const states: SessionState[] = [];
    const p = poller(connectBot(cloud('t1', 't2'), 'bot_1', ORIGIN, fetcher), 'me', 's1', (s) => states.push(s));
    p.state.poll();
    await vi.advanceTimersByTimeAsync(29_999);
    expect(states).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(states).toEqual([{ status: 'offline' }]);
    p.stop();
  });

  it('replays a timed-out message with the same request ID', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const fetcher = vi.fn<typeof fetch>(async (_url, init) =>
      ++calls === 1 ? hanging(init!.signal!) : json(200, { data: { id: 's1' } }),
    );
    const link = connectBot(cloud('t1'), 'bot_1', ORIGIN, fetcher);
    const sent = link.send({ kind: 'direct', audienceRevision: 1, requestId: 'r-1', question: 'Hi' });
    await vi.advanceTimersByTimeAsync(15_000);
    await expect(sent).resolves.toEqual({ id: 's1' });
    const bodies = fetcher.mock.calls.map(([, init]) => JSON.parse(String(init!.body)));
    expect(bodies).toEqual([
      expect.objectContaining({ requestId: 'r-1' }),
      expect.objectContaining({ requestId: 'r-1' }),
    ]);
  });
});
