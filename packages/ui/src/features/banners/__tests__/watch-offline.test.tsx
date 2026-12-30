import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import { formatClock } from '@/lib/format-clock';
import { getHost, resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { markOffline, recordWorker, useWorkerSessions } from '../../sessions/runtime/worker-sessions';
import { chatToSessionItem } from '../../sessions/view-model/chat-to-thread-custom';
import { AWAY_MS, watchOffline } from '../watch-offline';

vi.mock('../../projects/placement/worker-client', () => ({ workerLabel: () => 'Studio' }));

const START = Date.parse('2026-12-30T14:20:00Z');
const list = (...states: Chat['displayStatus'][]) =>
  recordWorker('studio', {
    items: states.map((displayStatus, i) => chatToSessionItem({ id: `c${i}`, projectId: 'p', displayStatus } as Chat)),
    projects: [],
    bots: {},
  });

let internet: ReturnType<typeof vi.fn>;
let banners: ReturnType<typeof vi.spyOn>;
let stop: () => void;

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  internet = vi.fn(async () => new Response());
  vi.stubGlobal('fetch', internet);
  useWorkerSessions.setState({ workers: {} });
  setHostForTesting(new FakeHostBridge());
  banners = vi.spyOn(getHost(), 'notify').mockResolvedValue(true);
  stop = watchOffline();
});
afterEach(() => {
  stop();
  resetHostForTesting();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('tells once, after five minutes, how many agents worked on the lost worker', async () => {
  list('working', 'working', 'idle');
  markOffline('studio');
  await vi.advanceTimersByTimeAsync(AWAY_MS - 1);
  expect(banners).not.toHaveBeenCalled();
  markOffline('studio');
  await vi.advanceTimersByTimeAsync(3 * AWAY_MS);
  expect(banners.mock.calls).toEqual([['Studio is offline', `2 agents were working there at ${formatClock(START)}`]]);
});

it.each<[string, () => void]>([
  ['nobody worked there', () => (list('idle'), markOffline('studio'))],
  ['it came back meanwhile', () => (list('working'), markOffline('studio'), list('working'))],
  [
    'this Mac has no internet',
    () => {
      internet.mockRejectedValue(new TypeError('Failed to fetch'));
      list('working');
      markOffline('studio');
    },
  ],
])('says nothing when %s', async (_name, happens) => {
  happens();
  await vi.advanceTimersByTimeAsync(2 * AWAY_MS);
  expect(banners).not.toHaveBeenCalled();
});

it('waits again after the computer slept through the five minutes', async () => {
  list('working');
  markOffline('studio');
  vi.setSystemTime(START + 3_600_000);
  await vi.advanceTimersByTimeAsync(AWAY_MS);
  expect(banners).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(AWAY_MS);
  expect(banners).toHaveBeenCalledTimes(1);
});
