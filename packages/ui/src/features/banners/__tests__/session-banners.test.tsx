import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Chat, Project } from '@qlan-ro/mainframe-types';
import { getHost, resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { useSettingsStore } from '@/store/settings';
import { markRead } from '../../sessions/read-marks';
import { markOffline, recordWorker, useWorkerSessions } from '../../sessions/runtime/worker-sessions';
import { chatToSessionItem } from '../../sessions/view-model/chat-to-thread-custom';
import { tellAttention } from '../raise-banner';
import { SHARED_MS, watchSessions } from '../session-banners';

const START = Date.parse('2026-12-30T10:00:00Z');
const at = (seconds: number) => new Date(START + seconds * 1000).toISOString();
const chat = (id: string, extra: Partial<Chat> = {}) =>
  chatToSessionItem({ id, title: `Session ${id}`, projectId: 'p', status: 'active', ...extra } as Chat);
const ended = (id: string, extra: Partial<Chat> = {}) =>
  chat(id, { displayStatus: 'idle', unreadAt: at(5), updatedAt: at(5), ...extra });
const failed = (id: string, extra: Partial<Chat> = {}) => ended(id, { failedAt: at(5), ...extra });
const asks = (id: string, waitingText: string) =>
  chat(id, { displayStatus: 'waiting', waitingReason: 'permission', waitingText, updatedAt: at(5) });

const list = (items: ReturnType<typeof chat>[], worker = 'local') =>
  recordWorker(worker, { items, projects: [], bots: {} });

let banners: ReturnType<typeof vi.spyOn>;
let stop: () => void;

beforeEach(() => {
  vi.useFakeTimers({ now: START });
  useWorkerSessions.setState({ workers: {} });
  setHostForTesting(new FakeHostBridge());
  useSettingsStore.getState().loadGeneral({});
  banners = vi.spyOn(getHost(), 'notify').mockResolvedValue(true);
  list([chat('a'), chat('b'), chat('c')]);
  stop = watchSessions();
});
afterEach(() => {
  stop();
  useSettingsStore.setState(useSettingsStore.getInitialState(), true);
  resetHostForTesting();
  vi.useRealTimers();
});

it('tells at once what a session asks, once per request', () => {
  list([asks('a', 'pnpm db:migrate')]);
  list([asks('a', 'pnpm db:migrate'), chat('b')]);
  expect(banners.mock.calls).toEqual([
    ['Session a', 'Permission to run pnpm db:migrate', { workerId: 'local', chatId: 'a' }],
  ]);
  list([asks('a', 'pnpm test')]);
  expect(banners).toHaveBeenCalledTimes(2);
});

it.each([
  ['one that finished', [ended('a', { outcome: 'Now 286 kB' })], ['Session a', 'Now 286 kB', 'a']],
  [
    'one that failed',
    [failed('a', { failureReason: 'Lost the network' })],
    ['Session a', 'Failed: Lost the network', 'a'],
  ],
  [
    'several, the failed ones by name',
    [ended('a'), failed('b'), ended('c')],
    ['1 session failed, 2 finished', 'Failed: Session b', 'b'],
  ],
  ['several that finished', [ended('a'), ended('b')], ['2 sessions finished', 'Session a, Session b', 'a']],
])('shares one banner among the sessions that end within a minute: %s', (_name, items, [title, body, chatId]) => {
  for (let i = 1; i <= items.length; i++) list(items.slice(0, i));
  vi.advanceTimersByTime(SHARED_MS - 1);
  expect(banners).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(banners.mock.calls).toEqual([[title, body, { workerId: 'local', chatId }]]);
});

it.each<[string, () => void]>([
  ['read on another device', () => list([ended('a', { unreadAt: undefined })])],
  ['read on this one', () => markRead('local', new Map([['a', at(5)]]))],
  ['working again', () => list([ended('a', { displayStatus: 'working' })])],
  [
    'switched off in Settings',
    () => useSettingsStore.getState().patchGeneral({ notifications: { chat: { taskComplete: false } } }),
  ],
])('leaves out a finished session that is %s before its banner', (_name, happens) => {
  list([ended('a')]);
  happens();
  vi.advanceTimersByTime(SHARED_MS);
  expect(banners).not.toHaveBeenCalled();
});

it('says nothing about a stopped session, or about what waited and ended before', () => {
  list([ended('a', { unreadAt: undefined }), ended('old', { unreadAt: at(-60) })]);
  list(
    [asks('x', 'ls')].map((item) => ({ ...item, custom: { ...item.custom, updatedAt: START - 1 } })),
    'studio',
  );
  vi.advanceTimersByTime(SHARED_MS);
  expect(banners).not.toHaveBeenCalled();
});

it('tells what ended on a worker that was away meanwhile', () => {
  list([chat('a')], 'studio');
  markOffline('studio');
  list([ended('a')], 'studio');
  vi.advanceTimersByTime(SHARED_MS);
  expect(banners.mock.calls).toEqual([['Session a', 'Finished', { workerId: 'studio', chatId: 'a' }]]);
});

it('keeps what happens until the switches are known, then tells only what they allow', () => {
  useSettingsStore.setState({ generalLoaded: false });
  list([ended('a'), chat('b')]);
  vi.advanceTimersByTime(SHARED_MS);
  list([ended('a'), asks('b', 'pnpm test')]);
  vi.advanceTimersByTime(SHARED_MS);
  expect(banners).not.toHaveBeenCalled();
  useSettingsStore.getState().loadGeneral({ notifications: { chat: { taskComplete: false } } });
  vi.advanceTimersByTime(SHARED_MS);
  expect(banners.mock.calls).toEqual([
    ['Session b', 'Permission to run pnpm test', { workerId: 'local', chatId: 'b' }],
  ]);
});

it('tells about an answer itself when the session that asked is not listed any more', () => {
  list([chat('a'), ended('b', { askedByChatId: 'a' }), ended('c', { askedByChatId: 'archived' })]);
  vi.advanceTimersByTime(SHARED_MS);
  expect(banners.mock.calls).toEqual([['Session c', 'Finished', { workerId: 'local', chatId: 'c' }]]);
});

it.each([
  ['finished', true, ended('b'), []],
  ['failed', true, failed('b'), [['Session b', 'Failed', { workerId: 'local', chatId: 'b' }]]],
  [
    'finished, with Mainframe in front at the notice,',
    false,
    ended('c'),
    [['Session c', 'Finished', { workerId: 'local', chatId: 'c' }]],
  ],
])('tells a session that %s right after its own notice only when that is news', async (_name, shown, item, told) => {
  banners.mockResolvedValueOnce(shown);
  await tellAttention('local', item.id, item.title!, 'Build is green');
  list([item]);
  vi.advanceTimersByTime(SHARED_MS);
  expect(banners.mock.calls.slice(1)).toEqual(told);
});

it.each([
  ['a coordinator', 'p', 'Coordinator', 'Northwind / Coordinator'],
  ['a specialist', 'p', 'Finch', 'Northwind / Finch'],
  ['the personal assistant', 'no-project', 'Personal assistant', 'Personal assistant'],
])('names %s with its project, if it has one', (_, projectId, name, title) => {
  const projects = [{ id: 'p', name: 'Northwind' } as Project];
  const bots = { bot: { id: 'bot', name, coordinator: name !== 'Finch', chatId: 'lead', projectId } };
  const items = [ended('lead', { projectId, title: name, outcome: 'Now 286 kB' })];
  recordWorker('local', { items, projects, bots });
  vi.advanceTimersByTime(SHARED_MS);
  expect(banners.mock.calls).toEqual([[title, 'Now 286 kB', { workerId: 'local', chatId: 'lead' }]]);
});
