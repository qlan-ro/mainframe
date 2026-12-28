import { afterEach, describe, expect, it, vi } from 'vitest';
import { connectSharedBot, type SharedBotSend } from '../src/api/shared-bot-link';
import { sharedBotOrigin } from '../src/api/shared-bot-host';

const ORIGIN = 'https://bot-626f745f31.workers.example.test';
const later = () => new Date(Date.now() + 5 * 60_000).toISOString();

function cloud(...tickets: string[]) {
  const queue = [...tickets];
  return {
    access: vi.fn(async (botId: string) => ({ botId, ticket: queue.shift()!, expiresAt: later() })),
    release: vi.fn(async (_botId: string, _ticket: string) => null),
  };
}

const reply = (status: number, body: unknown) => ({ status, body });

afterEach(() => vi.useRealTimers());

describe('sharedBotOrigin', () => {
  it.each([
    ['UTF-8 hex of the ID under the worker domain', 'bot_1', 'workers.example.test', ORIGIN],
    ['non-ASCII IDs as lowercase hex', 'é', 'bots.example', 'https://bot-c3a9.bots.example'],
  ])('%s', (_name, id, domain, expected) => {
    expect(sharedBotOrigin(id, domain)).toBe(expected);
  });

  it.each([undefined, '', 'localhost', 'evil.example/path', 'bots.example:8080'])(
    'refuses worker domain %j',
    (domain) => {
      expect(() => sharedBotOrigin('atlas', domain)).toThrow('Shared bots are unavailable in this build.');
    },
  );

  it('refuses an ID too long for one DNS label', () => {
    expect(() => sharedBotOrigin('x'.repeat(40), 'bots.example')).toThrow('invalid ID');
  });
});

describe('connectSharedBot', () => {
  it('reads a session with the held ticket at the escaped path', async () => {
    const send = vi.fn<SharedBotSend>(async () =>
      reply(200, {
        data: {
          id: 's1',
          membershipId: 'olivia',
          kind: 'direct',
          updatedAt: '2026-12-19T10:00:00Z',
          running: true,
          revision: 'r1',
          rows: [{ role: 'user', text: 'Landing page?', complete: true }],
        },
      }),
    );
    const session = await connectSharedBot(cloud('t1'), 'bot_1', ORIGIN, send).session('s/1');
    expect(session.rows).toEqual([{ id: '0', role: 'user', text: 'Landing page?', complete: true }]);
    expect(send.mock.calls[0]!.slice(0, 2)).toEqual([
      `${ORIGIN}/shared-bot/sessions/s%2F1`,
      { method: 'GET', ticket: 't1', body: undefined },
    ]);
  });

  it.each([
    [
      'a worker that names its conversations',
      { title: 'Hero copy', running: false, waiting: true, waitingReason: 'question' },
    ],
    ['an older worker', {}],
  ])('lists conversations from %s', async (_name, reported) => {
    const item = { id: 's1', membershipId: 'olivia', kind: 'direct', updatedAt: '2026-12-19T10:00:00Z', ...reported };
    const send = vi.fn<SharedBotSend>(async () => reply(200, { data: [item] }));
    await expect(connectSharedBot(cloud('t1'), 'bot_1', ORIGIN, send).sessions()).resolves.toEqual([item]);
  });
});

describe('connectSharedBot retries', () => {
  it('refreshes a refused ticket once, then releases the held ticket on close', async () => {
    const api = cloud('old', 'new');
    const send = vi
      .fn<SharedBotSend>()
      .mockResolvedValueOnce(reply(401, { code: 'inactive', error: 'Expired' }))
      .mockResolvedValueOnce(reply(200, { data: [] }));
    const link = connectSharedBot(api, 'bot_1', ORIGIN, send);
    await expect(link.sessions()).resolves.toEqual([]);
    expect(send.mock.calls.map(([, call]) => call.ticket)).toEqual(['old', 'new']);
    expect(api.release).toHaveBeenCalledWith('bot_1', 'old');
    link.close();
    expect(api.release).toHaveBeenLastCalledWith('bot_1', 'new');
  });

  it('reports lost access when a fresh ticket is also refused', async () => {
    const send = vi.fn<SharedBotSend>(async () => reply(403, { code: 'forbidden', error: 'No access' }));
    await expect(connectSharedBot(cloud('a', 'b'), 'bot_1', ORIGIN, send).sessions()).rejects.toMatchObject({
      status: 403,
    });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('replays a message with the same request ID after a dropped connection', async () => {
    const send = vi
      .fn<SharedBotSend>()
      .mockRejectedValueOnce(new TypeError('Network down'))
      .mockResolvedValueOnce(reply(200, { data: { id: 's9' } }));
    const message = { kind: 'consult' as const, audienceRevision: 7, requestId: 'req-1', question: 'Hero copy?' };
    await expect(connectSharedBot(cloud('t1'), 'bot_1', ORIGIN, send).send(message)).resolves.toEqual({ id: 's9' });
    expect(send.mock.calls.map(([, call]) => call.body)).toEqual([message, message]);
  });
});

describe('connectSharedBot ticket renewal', () => {
  it('asks Cloud for a new ticket once the held one is near expiry', async () => {
    vi.useFakeTimers();
    const api = cloud('t1', 't2');
    const link = connectSharedBot(api, 'bot_1', ORIGIN, async () => reply(200, { data: [] }));
    await link.sessions();
    await link.sessions();
    vi.advanceTimersByTime(4.6 * 60_000);
    await link.sessions();
    expect(api.access).toHaveBeenCalledTimes(2);
    expect(api.release).toHaveBeenCalledWith('bot_1', 't1');
  });

  it('gives up the old ticket only for a new one, and asks once for callers refused together', async () => {
    const api = cloud('old', 'new');
    let refusing = true;
    const send = vi.fn<SharedBotSend>(async (_url, { ticket }) =>
      ticket === 'old' && refusing ? reply(401, { code: 'inactive', error: 'Expired' }) : reply(200, { data: [] }),
    );
    api.access.mockImplementationOnce(async (botId) => ({ botId, ticket: 'old', expiresAt: later() }));
    const link = connectSharedBot(api, 'bot_1', ORIGIN, send);
    refusing = false;
    await link.sessions();
    refusing = true;
    api.access.mockImplementationOnce(async (botId) => {
      expect(api.release).not.toHaveBeenCalled();
      return { botId, ticket: 'new', expiresAt: later() };
    });
    await Promise.all([link.sessions(), link.sessions(), link.sessions()]);
    expect(api.access).toHaveBeenCalledTimes(2);
    expect(api.release.mock.calls).toEqual([['bot_1', 'old']]);
  });
});

describe('connectSharedBot snapshots and late replies', () => {
  it('names the revision it has and keeps that conversation when nothing changed', async () => {
    const session = { id: 's1', membershipId: 'olivia', kind: 'direct', updatedAt: 't', running: false, rows: [] };
    const send = vi
      .fn<SharedBotSend>()
      .mockResolvedValueOnce(reply(200, { data: { ...session, revision: 'r/1' } }))
      .mockResolvedValueOnce(reply(200, { data: { unchanged: true, revision: 'r/1' } }))
      .mockResolvedValueOnce(reply(200, { data: { ...session, running: true, revision: 'r2' } }));
    const link = connectSharedBot(cloud('t1'), 'bot_1', ORIGIN, send);
    const first = await link.session('s1');
    expect(await link.session('s1', first)).toBe(first);
    expect((await link.session('s1', first)).running).toBe(true);
    expect(send.mock.calls[1]![0]).toBe(`${ORIGIN}/shared-bot/sessions/s1?revision=r%2F1`);
  });

  it('releases a ticket that arrives after close and does not send', async () => {
    let grant!: (value: { botId: string; ticket: string; expiresAt: string }) => void;
    const api = {
      access: vi.fn(() => new Promise<never>((resolve) => (grant = resolve as never))),
      release: vi.fn(async () => null),
    };
    const send = vi.fn<SharedBotSend>();
    const link = connectSharedBot(api, 'bot_1', ORIGIN, send);
    const pending = link.sessions();
    link.close();
    grant({ botId: 'bot_1', ticket: 'late', expiresAt: later() });
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(api.release).toHaveBeenCalledWith('bot_1', 'late');
    expect(send).not.toHaveBeenCalled();
  });

  it.each([
    ['an unreadable snapshot', { data: [{ id: 's1', kind: 'group' }] }, /unreadable/],
    ['a ticket for another bot', null, /Invalid shared bot access/],
  ])('rejects %s', async (_name, body, error) => {
    const api = body
      ? cloud('t1')
      : { ...cloud(), access: vi.fn(async () => ({ botId: 'other', ticket: 't', expiresAt: later() })) };
    await expect(connectSharedBot(api, 'bot_1', ORIGIN, async () => reply(200, body)).sessions()).rejects.toThrow(
      error,
    );
  });
});
