import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CloudError } from '../src/api/cloud';
import type { BotLink } from '../src/api/shared-bot-link';
import { poller, type SessionState, type Visibility } from '../src/api/shared-bot-poller';
import type { BotSession } from '../src/api/shared-bot-types';

const session = (over: Partial<BotSession> = {}): BotSession => ({
  id: 's1',
  membershipId: 'me',
  kind: 'direct',
  updatedAt: 't',
  running: false,
  waiting: false,
  revision: '',
  rows: [],
  ...over,
});
const answer = { id: '1', role: 'assistant' as const, text: 'Yes', complete: true };
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

function start(first: BotSession, visibility?: Visibility) {
  const read = vi.fn(async (_id: string, _known?: BotSession) => first);
  const link = { session: read, sessions: vi.fn(), close: vi.fn() } as unknown as BotLink;
  const states: SessionState[] = [];
  const p = poller(link, 'me', 's1', (state) => states.push(state), visibility);
  p.state.poll();
  return { read, states, p };
}

function screen() {
  let hidden = false;
  let shown: (() => void) | undefined;
  return {
    visibility: { hidden: () => hidden, onShow: (wake) => ((shown = wake), () => (shown = undefined)) } as Visibility,
    hide: () => void (hidden = true),
    show: () => ((hidden = false), shown?.()),
  };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('rests while hidden, and reads at once when shown again', async () => {
  const { visibility, hide, show } = screen();
  const { read, p } = start(session({ running: true }), visibility);
  await pass(1500);
  expect(read).toHaveBeenCalledTimes(2);
  hide();
  await pass(60_000);
  expect(read).toHaveBeenCalledTimes(3);
  show();
  await pass(1500);
  expect(read).toHaveBeenCalledTimes(5);
  p.stop();
  show();
  await pass(5000);
  expect(read).toHaveBeenCalledTimes(5);
});

it('keeps polling for voice, which has no window to hide', async () => {
  const { read, p } = start(session({ running: true }));
  await pass(15_000);
  expect(read).toHaveBeenCalledTimes(11);
  p.stop();
});

it('stops at a consult’s answer, but not while it waits or has not started', async () => {
  const waiting = session({ kind: 'consult', waiting: true, rows: [answer] });
  const { read, p } = start(session({ kind: 'consult' }));
  await pass(5000);
  read.mockResolvedValue(waiting);
  await pass(5000);
  read.mockResolvedValue(session({ kind: 'consult', rows: [answer] }));
  await pass(5000);
  expect(read).toHaveBeenCalledTimes(4);
  await pass(60_000);
  expect(read).toHaveBeenCalledTimes(4);
  p.state.poll();
  await pass(0);
  expect(read).toHaveBeenCalledTimes(5);
  p.stop();
});

it('hands on only what changed, and says when the worker is back', async () => {
  const known = session();
  const { read, states, p } = start(known);
  await pass(10_000);
  expect(states).toEqual([{ status: 'ready', session: known }]);
  expect(read).toHaveBeenLastCalledWith('s1', known);
  read.mockRejectedValueOnce(new Error('offline'));
  await pass(10_000);
  expect(states.map(({ status }) => status)).toEqual(['ready', 'offline', 'ready']);
  read.mockRejectedValueOnce(new CloudError(404, 'gone', 'Gone'));
  await pass(60_000);
  expect(states.at(-1)).toEqual({ status: 'lost', message: 'This shared conversation is unavailable.' });
  const reads = read.mock.calls.length;
  await pass(60_000);
  expect(read).toHaveBeenCalledTimes(reads);
  p.stop();
});
