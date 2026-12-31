/** When a sent message is settled: by the daemon's word alone (docs/guides/acp-first-party-clients.md). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import { keyedMessageId } from '@/features/chat/controller/keyed-message-id';
import { MOVE_MS, SendFollower, unsettledSends } from './unsettled-sends';

vi.mock('@/features/chat/controller/keyed-message-id', async (original) => {
  const real = await original<typeof import('@/features/chat/controller/keyed-message-id')>();
  return { keyedMessageId: vi.fn(real.keyedMessageId) };
});

type State = Parameters<typeof unsettledSends>[0];
const PENDING = { clientId: 'send', idempotencyKey: 'key', status: 'pending' };
const FAILED = { ...PENDING, status: 'failed' };

function chat({ pending, queue = [], shown = [] }: { pending?: object; queue?: string[]; shown?: string[] }) {
  return {
    pendingUserMessages: pending ? { send: pending } : {},
    interactions: { permissions: {}, queued: Object.fromEntries(queue.map((messageId) => [messageId, { messageId }])) },
    messages: shown.map((id) => ({ id })),
  } as unknown as State;
}

it.each<[string, Parameters<typeof chat>[0], string | undefined]>([
  ['on its way, written or not', { pending: PENDING }, 'sending'],
  ['answered as inserted', { pending: { ...PENDING, inserted: true } }, undefined],
  ['shown in the daemon’s queue', { pending: PENDING, queue: ['m'] }, 'queued'],
  ['shown in the transcript before its answer', { pending: PENDING, shown: ['m'] }, undefined],
  ['a steer the queue and the transcript both show', { pending: PENDING, queue: ['m'], shown: ['m'] }, 'queued'],
  ['refused', { pending: FAILED }, 'refused'],
  ['without an answer when its connection closed', { pending: { ...FAILED, deliveryUnknown: true } }, 'unknown'],
  ['without an answer, but queued', { pending: { ...FAILED, deliveryUnknown: true }, queue: ['m'] }, 'queued'],
  ['without an answer, but in', { pending: { ...FAILED, deliveryUnknown: true }, shown: ['m'] }, undefined],
  ['moved to the held rows, or removed', {}, undefined],
])('a message %s', (_name, state, expected) => {
  const sends = unsettledSends(chat(state), (key) => (key === 'key' ? 'm' : undefined));
  expect(sends).toEqual(expected ? [{ id: 'send', key: 'key', state: expected }] : []);
});

beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
afterEach(() => void vi.useRealTimers());

/** A page opening a chat whose message an earlier page left with the daemon. */
async function reopened({ returned, hasMore = false }: { returned?: true; hasMore?: boolean } = {}) {
  const messageId = await keyedMessageId('chat', 'key');
  let state = { ...chat({}), chatId: 'chat', loadState: { type: 'loading' }, historyWindow: { hasMore } };
  const around = vi.fn();
  let changed = () => {};
  const report = vi.fn();
  const controller = {
    getState: () => state,
    subscribeState: (listener: () => void) => ((changed = listener), () => {}),
    subagentHistory: { around },
  } as unknown as AcpChatController;
  const follower = new SendFollower(controller, report);
  follower.show([{ id: 'send', key: 'key', ...(returned && { returned }) }]);
  await vi.waitFor(() => expect(report).toHaveBeenCalled());
  // The follower's own id may take longer than the one above.
  await Promise.all(vi.mocked(keyedMessageId).mock.results.map(({ value }) => value));
  return {
    messageId,
    follower,
    around,
    latest: () => report.mock.lastCall![0],
    daemonShows: (place: Parameters<typeof chat>[0]) => {
      state = { ...state, ...chat(place), loadState: { type: 'ready' } };
      changed();
    },
  };
}

const QUEUED = [{ id: 'send', key: 'key', state: 'queued' }];

it('follows an earlier page’s message from the daemon’s queue into the transcript', async () => {
  const page = await reopened();
  vi.advanceTimersByTime(60_000);
  expect(page.latest()).toEqual(QUEUED);
  page.daemonShows({ queue: [page.messageId] });
  page.daemonShows({});
  expect(page.latest()).toEqual(QUEUED);
  page.daemonShows({ shown: [page.messageId] });
  expect(page.latest()).toEqual([]);
  vi.advanceTimersByTime(MOVE_MS);
  expect(page.latest()).toEqual([]);
});

it('gives an earlier page’s message back once the daemon shows it nowhere', async () => {
  const page = await reopened();
  page.daemonShows({});
  vi.advanceTimersByTime(MOVE_MS);
  expect(page.latest()).toEqual([{ ...QUEUED[0], state: 'unknown' }]);
});

const PENDING_ANSWER = new Promise<never>(() => {});
it.each([
  ['has it', () => Promise.resolve({ stale: false }), []],
  ['does not have it', () => Promise.resolve({ stale: true }), [{ ...QUEUED[0], state: 'unknown' }]],
  ['does not say', () => PENDING_ANSWER, QUEUED],
  ['cannot look', () => Promise.resolve(null), QUEUED],
  ['fails to look', () => Promise.reject(new Error('offline')), QUEUED],
])(
  'asks for an earlier page’s message in history it has not loaded: the daemon %s',
  async (_name, answer, expected) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const page = await reopened({ hasMore: true });
    page.around.mockImplementation(answer);
    page.daemonShows({ shown: ['a later turn'] });
    await vi.advanceTimersByTimeAsync(MOVE_MS);
    expect(page.around).toHaveBeenCalledWith(page.messageId);
    expect(page.latest()).toEqual(expected);
  },
);

const DELIVERED = [{ id: 'send', key: 'key', state: 'delivered' }];
it.each<[string, Parameters<typeof chat>[0], object | undefined, object[]]>([
  ['in the transcript', { shown: ['m'] }, undefined, DELIVERED],
  ['in older history', {}, { stale: false }, DELIVERED],
  ['in the queue', { queue: ['m'] }, undefined, QUEUED],
  ['nowhere', {}, { stale: true }, []],
])('says of a message that is back in the phone’s composer when the daemon has it: %s', async (...row) => {
  const [, place, older, expected] = row;
  const page = await reopened({ returned: true, hasMore: older !== undefined });
  page.around.mockResolvedValue(older);
  expect(page.latest()).toEqual([]);
  const at = (ids?: string[]) => ids?.map(() => page.messageId);
  page.daemonShows({ queue: at(place.queue), shown: at(place.shown) });
  await vi.advanceTimersByTimeAsync(MOVE_MS);
  expect(page.latest()).toEqual(expected);
});

it('concludes nothing about it behind another chat, and settles it when the user removes it', async () => {
  const page = await reopened();
  page.daemonShows({});
  page.follower.hide();
  vi.advanceTimersByTime(MOVE_MS);
  expect(page.latest()).toEqual(QUEUED);
  page.follower.removed(page.messageId);
  expect(page.latest()).toEqual([]);
});
