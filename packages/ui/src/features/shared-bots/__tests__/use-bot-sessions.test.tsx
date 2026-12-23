import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CloudApi, CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { setOnScreen } from '../../cloud/project-poll';
import { closeSharedBot, openDirectConversation } from '../api';
import type { Scope } from '../audience';
import { sawSession, useBotSessions } from '../use-bot-sessions';

const base = {
  projectId: 'northwind',
  workerId: 'studio',
  workerName: 'Studio Server',
  audienceRevision: 1,
  adapterId: null,
  model: null,
  createdBy: 'owner',
  createdAt: '2026-12-19T09:00:00Z',
  revision: 1,
  removedAt: null,
  audience: 'project' as const,
};
const designer: SharedBot = { ...base, id: 'designer', name: 'Designer' };
const misconfigured: SharedBot = { ...base, id: 'x'.repeat(40), name: 'Broken' };
const summary = { id: 's1', membershipId: 'olivia', kind: 'direct', updatedAt: '2026-12-19T10:00:00Z', running: false };
const ok = (...sessions: object[]) => new Response(JSON.stringify({ data: sessions }), { status: 200 });

const transport = vi.fn<CloudTransport>(async ({ path }) => ({
  status: 200,
  body: {
    data: path.endsWith('/release') ? null : { botId: 'designer', ticket: 't', expiresAt: '2999-01-01T00:00:00Z' },
  },
}));
const scope: Scope = {
  project: {
    id: 'northwind',
    name: 'Northwind',
    membershipId: 'james',
    role: 'member',
    coordinatorName: null,
    coordinatorRevision: 0,
  },
  account: {
    profile: { id: 'u1', name: 'James' },
    api: {} as CloudApi,
    signal: new AbortController().signal,
    transport,
  },
};
const fetcher = vi.fn<typeof fetch>();
let visibility: DocumentVisibilityState = 'visible';

beforeEach(() => {
  vi.useFakeTimers();
  setOnScreen(['northwind']);
  vi.stubEnv('VITE_MAINFRAME_WORKER_DOMAIN', 'workers.example.test');
  vi.stubGlobal('fetch', fetcher);
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
});
afterEach(() => {
  fetcher.mockReset();
  visibility = 'visible';
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function show(state: DocumentVisibilityState) {
  visibility = state;
  document.dispatchEvent(new Event('visibilitychange'));
}

it('reports a misconfigured bot, and marks a list as offline until its worker answers again', async () => {
  fetcher.mockImplementation(async () => ok(summary));
  const bots = [designer, misconfigured];
  const { result } = renderHook(() => useBotSessions(scope, bots));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(result.current.entries.map((e) => e.id)).toEqual(['s1']);
  expect(result.current.issues).toEqual([{ bot: misconfigured, status: 'unavailable' }]);

  fetcher.mockRejectedValue(new TypeError('Failed to fetch'));
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  expect(result.current.entries).toMatchObject([{ id: 's1', offline: true }]);
  expect(result.current.issues).toContainEqual({ bot: designer, status: 'offline' });

  fetcher.mockImplementation(async () => ok(summary));
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  expect(result.current.entries).toMatchObject([{ id: 's1', offline: false }]);
  expect(result.current.issues).toEqual([{ bot: misconfigured, status: 'unavailable' }]);
});

it('stops reading while the window is hidden and refreshes when it returns', async () => {
  fetcher.mockImplementation(async () => ok(summary));
  const bots = [designer];
  renderHook(() => useBotSessions(scope, bots));
  await act(() => vi.advanceTimersByTimeAsync(0));
  const reads = () => fetcher.mock.calls.length;
  expect(reads()).toBe(1);
  show('hidden');
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect(reads()).toBe(1);
  await act(async () => show('visible'));
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(reads()).toBe(2);
});

it('asks once a minute while its project is not on screen, and at once when it comes back', async () => {
  fetcher.mockImplementation(async () => ok(summary));
  setOnScreen([]);
  const bots = [designer];
  renderHook(() => useBotSessions(scope, bots));
  await act(() => vi.advanceTimersByTimeAsync(59_000));
  expect(fetcher).toHaveBeenCalledTimes(1);
  await act(() => vi.advanceTimersByTimeAsync(2000));
  expect(fetcher).toHaveBeenCalledTimes(2);
  setOnScreen(['northwind']);
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(fetcher).toHaveBeenCalledTimes(3);
});

it('keeps asking at the usual pace while the person’s own conversation is under way, and when they leave it', async () => {
  const mine = { ...summary, id: 'own', membershipId: 'james' };
  fetcher.mockImplementation(async () => ok({ ...mine, running: true }));
  setOnScreen([]);
  const bots = [designer];
  renderHook(() => useBotSessions(scope, bots));
  await act(() => vi.advanceTimersByTimeAsync(10_500));
  expect(fetcher).toHaveBeenCalledTimes(2);
  fetcher.mockImplementation(async () => ok(mine));
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  expect(fetcher).toHaveBeenCalledTimes(3);
  await act(() => vi.advanceTimersByTimeAsync(20_000));
  expect(fetcher).toHaveBeenCalledTimes(3);
  openDirectConversation('p1', 'designer');
  closeSharedBot();
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(fetcher).toHaveBeenCalledTimes(4);
});

it('reads the list at once when an open conversation changed, and keeps up while the bot answers this person', async () => {
  setOnScreen([]);
  const answers = (over: object) => new Response(JSON.stringify({ data: [{ ...summary, ...over }] }), { status: 200 });
  fetcher.mockImplementation(async () => answers({ membershipId: 'james', running: true }));
  const bots = [designer];
  const { result } = renderHook(() => useBotSessions(scope, bots));
  await act(() => vi.advanceTimersByTimeAsync(11_000));
  expect(fetcher).toHaveBeenCalledTimes(2);

  const waits = { membershipId: 'james', running: true, waiting: true };
  fetcher.mockImplementation(async () => answers(waits));
  sawSession('designer', { ...result.current.entries[0]! });
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(fetcher).toHaveBeenCalledTimes(2);
  sawSession('designer', { ...result.current.entries[0]!, waiting: true });
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(result.current.entries).toMatchObject([waits]);
});
