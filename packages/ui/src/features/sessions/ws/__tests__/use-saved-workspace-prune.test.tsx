/** On every connect the workspaces of sessions that ended while this client was away leave the storage. */
import { act, cleanup, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Chat, DaemonTarget } from '@qlan-ro/mainframe-types';

const { ws, network } = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    network: vi.fn<(url: string) => Promise<Response>>(),
    ws: {
      connected: true,
      listeners,
      subscribeConnection: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
  };
});
vi.mock('../../../../lib/daemon/ws-client', () => ({ daemonWs: ws }));
vi.stubGlobal('fetch', network);

import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { nameWorkerDatabase, workerDatabase } from '@/lib/daemon/worker-database';
import { useLayoutStore } from '@/store/layout';
import { useSavedWorkspacePrune } from '../use-saved-workspace-prune';

const MAC = 'a'.repeat(32);
const STUDIO = 'b'.repeat(32);
const local: DaemonTarget = { id: 'local', kind: 'local', label: '', baseUrl: 'http://127.0.0.1:1', token: null };
const studio: DaemonTarget = { ...local, id: 'studio', kind: 'remote', baseUrl: 'https://studio.example.com' };

/** What each worker has: its database id and its chats. A side chat is found by its own id only. */
interface Worker {
  database: string;
  chats: Record<string, Chat['status']>;
  side: string[];
}
let workers: Record<string, Worker>;

function answer(url: string): Response {
  const { hostname, pathname, searchParams } = new URL(url);
  const { database, chats, side } = workers[hostname]!;
  const ok = (data: unknown) => Response.json({ success: true, data });
  if (pathname.endsWith('/continuation-worker-id')) return ok({ id: database });
  if (pathname === '/api/chats') {
    const ids = searchParams.get('ids')!.split(',');
    return ok(ids.filter((id) => chats[id]).map((id) => ({ id, status: chats[id] })));
  }
  const id = pathname.split('/').pop()!;
  if (chats[id] || side.includes(id)) return ok({ id });
  return Response.json({ success: false, error: 'Chat not found' }, { status: 404 });
}

/** Opens each session on its worker, with a file in its workspace. */
function openOn(target: DaemonTarget, database: string | null, ...ids: string[]) {
  setActiveDaemon(target);
  nameWorkerDatabase(database);
  for (const id of ids) {
    useLayoutStore.getState().setActiveSession(id);
    useLayoutStore.getState().openFileTab({ kind: 'code', path: `${id}.ts`, title: id }, 'permanent');
  }
}
const saved = (worker = 'local') =>
  Object.keys(JSON.parse(localStorage.getItem(`mf:session-layout::${worker}`)!).state.sessions);
function setConnected(connected: boolean) {
  ws.connected = connected;
  ws.listeners.forEach((listener) => listener());
}
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));
async function connect() {
  cleanup();
  renderHook(() => useSavedWorkspacePrune(1));
  await settle();
}

beforeEach(() => {
  localStorage.clear();
  ws.connected = true;
  useLayoutStore.setState({ sessions: new Map(), activeSessionId: null });
  workers = {
    '127.0.0.1': { database: MAC, chats: { here: 'active', archived: 'archived' }, side: ['side'] },
    'studio.example.com': { database: STUDIO, chats: { far: 'active' }, side: [] },
  };
  network.mockReset().mockImplementation(async (url) => answer(url));
});

it('lets go of what was archived or deleted, and keeps what the worker has and what is on another worker', async () => {
  openOn(studio, STUDIO, 'far');
  openOn(local, MAC, 'here', 'side', 'archived', 'deleted');
  await connect();
  expect(saved()).toEqual(['far', 'here', 'side']);
});

it('does so again on a later connect', async () => {
  openOn(local, MAC, 'here');
  await connect();
  workers['127.0.0.1']!.chats = {};
  setConnected(false);
  await settle();
  expect(saved()).toEqual(['here']);
  setConnected(true);
  await settle();
  expect(saved()).toEqual([]);
});

it.each<[late: string, path: string, now: string]>([
  ['the database of a daemon that another one replaced', 'continuation-worker-id', STUDIO],
  ['an archived session that is back since the reconnect', 'ids=', MAC],
  ['a missing session that is back since the reconnect', '/api/chats/here', MAC],
])('ignores a late answer that names %s', async (_late, path, now) => {
  openOn(local, MAC, 'here');
  const chats: Worker['chats'] = path === 'ids=' ? { here: 'archived' } : {};
  workers['127.0.0.1'] = { database: MAC, chats, side: [] };
  let deliver: (() => void) | undefined;
  network.mockImplementation(async (url) => {
    const answered = answer(url);
    if (!deliver && url.includes(path)) await new Promise<void>((resolve) => (deliver = resolve));
    return answered;
  });
  await connect();
  expect(deliver).toBeDefined();
  setConnected(false);
  workers['127.0.0.1'] = { database: now, chats: { here: 'active' }, side: [] };
  setConnected(true);
  await settle();
  deliver!();
  await settle();
  expect(workerDatabase()).toBe(now);
  expect(saved()).toEqual(['here']);
});

it('keeps an unknown session saved before its worker was noted, and learns the worker of the known ones', async () => {
  openOn(local, null, 'here', 'unknown');
  await connect();
  expect(saved()).toEqual(['here', 'unknown']);
  workers['127.0.0.1']!.chats = {};
  await connect();
  expect(saved()).toEqual(['unknown']);
});

it('keeps everything when another data directory answers as this Mac', async () => {
  openOn(local, MAC, 'here', 'deleted');
  workers['127.0.0.1'] = { database: 'c'.repeat(32), chats: {}, side: [] };
  await connect();
  expect(saved()).toEqual(['here', 'deleted']);
});

it('asks about many sessions in parts, and deletes nothing unless all of them were answered', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const ids = Array.from({ length: 60 }, (_, i) => `gone-${i}`);
  openOn(local, MAC, ...ids, 'archived');
  let lists = 0;
  network.mockImplementation(async (url) => {
    if (url.includes('ids=') && ++lists === 2) throw new TypeError('Failed to fetch');
    return answer(url);
  });
  await connect();
  expect(lists).toBe(2);
  expect(saved()).toHaveLength(61);
  await connect();
  expect(saved()).toEqual([]);
});

it.each<[why: string, path: string, fail: () => Promise<Response>]>([
  ['the worker does not say which it is', 'continuation-worker-id', async () => Response.json({}, { status: 404 })],
  ['the last look at a missing session fails', '/api/chats/deleted', async () => Response.json({}, { status: 500 })],
  [
    'the connection was lost before the answer',
    'ids=',
    async () => (setConnected(false), Response.json({ success: true, data: [] })),
  ],
])('deletes nothing when %s', async (_why, path, fail) => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  openOn(local, MAC, 'here', 'archived', 'deleted');
  network.mockImplementation(async (url) => (url.includes(path) ? fail() : answer(url)));
  await connect();
  expect(network.mock.calls.some(([url]) => url.includes(path))).toBe(true);
  expect(saved()).toEqual(['here', 'archived', 'deleted']);
});
