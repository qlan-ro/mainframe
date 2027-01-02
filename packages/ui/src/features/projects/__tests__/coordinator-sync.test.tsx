/** An owner replaced the coordinator: what each of a member's own workers is asked to do, and when. */
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { rememberWorkspace } from '../../project-workers/known-workspaces';
import { mfToast } from '@/lib/toast';
import { refreshCloud } from '../../cloud/workspace';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { useWorkerSessions } from '../../sessions/runtime/worker-sessions';
import { useCoordinatorSync, useHoldCoordinator } from '../coordinator-sync';
import { coordinatorSlot, pinConversation, usePlacement } from '../placement/placement-store';
import { cloud, signIn, signOut } from '../settings/__tests__/cloud-net';
import { coordinator, listing } from '../settings/__tests__/fixtures';
import { net, refuse, resetNet, writes, type Sent } from '../settings/__tests__/worker-net';

vi.mock('@/lib/host', () => ({
  getHost: () => ({
    daemons: {
      list: async () => [{ id: 'studio', kind: 'remote', label: 'Studio', host: 'studio.example' }],
      getToken: async () => 'studio-token',
    },
  }),
}));

const REVISION = 4;
const origin = { workerId: 'local', projectId: 'p' };
const at = (coordinatorRevision: number) => ({ ...listing(coordinator), coordinatorRevision });
const linkStudio = () =>
  localStorage.setItem('mf:project-link:' + JSON.stringify(['studio', 'u2', 'north', 'mem-olivia']), 'sp');
const studioIs = (online: boolean) =>
  act(() => useWorkerSessions.setState({ workers: { studio: { items: [], projects: [], bots: {}, online } } }));

/** Stores the revision, as a worker does. */
function applying({ worker, path, body }: Sent) {
  if (!path.endsWith('/coordinator')) return undefined;
  const { cloudRevision, name } = body as { cloudRevision: number; name: string };
  net.bots[worker] = { ...listing({ ...coordinator, id: 'nova', name }), coordinatorRevision: cloudRevision };
  return undefined;
}

const reads = () => net.sent.filter((r) => r.path.endsWith('/bots')).length;
const wrapper = ({ children }: { children: ReactNode }) => <DaemonPortProvider port={1}>{children}</DaemonPortProvider>;

type Start = { replacing?: string; live?: number; name?: string };

async function start({ replacing, live = REVISION, name = 'Nova' }: Start = {}) {
  await signIn('member');
  cloud.coordinator = { name, revision: live };
  renderHook(
    () => {
      useHoldCoordinator(replacing);
      useCoordinatorSync();
    },
    { wrapper },
  );
  await act(async () => undefined);
}
const refresh = () => act(() => refreshCloud());

beforeEach(() => {
  resetNet();
  net.bots = { local: at(3), studio: at(0) };
  net.answer = applying;
  useWorkerSessions.setState({ workers: {} });
  vi.spyOn(mfToast, 'info').mockImplementation(() => '');
});
afterEach(() => {
  act(signOut);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('replaces the coordinator once on every linked worker, and on one that was offline when it is back', async () => {
  linkStudio();
  studioIs(false);
  await start();
  const replacement = { previousId: 'coordinator', name: 'Nova', adapterId: 'claude', cloudRevision: REVISION };
  const here = { worker: 'local', method: 'POST', path: '/api/projects/p/bots/coordinator', body: replacement };
  await waitFor(() => expect(writes()).toEqual([here]));
  studioIs(true);
  await waitFor(() => expect(writes()).toHaveLength(2));
  expect(writes()[1]).toEqual({ ...here, worker: 'studio', path: '/api/projects/sp/bots/coordinator' });
  await waitFor(() =>
    expect(mfToast.info).toHaveBeenCalledWith('Northwind has a new coordinator, Nova', expect.anything()),
  );
  await refresh();
  expect(writes()).toHaveLength(2);
});

it('says once that a new coordinator is called Coordinator', async () => {
  await start({ name: 'Coordinator' });
  await waitFor(() =>
    expect(mfToast.info).toHaveBeenCalledWith('Northwind has a new coordinator', {
      description: 'The project owner replaced the old one. Your chats with it are in the archive.',
    }),
  );
});

it.each<[string, number, Start, number]>([
  ['the worker already has this revision', REVISION, {}, 1],
  ['the worker is ahead of an old Cloud answer', 5, { live: 5 }, 1],
  ['the owner’s dialog is replacing it', 3, { replacing: 'north' }, 0],
])('changes nothing when %s', async (_, applied, options, asked) => {
  net.bots.local = at(applied);
  await start(options);
  await waitFor(() => expect(reads()).toBe(asked));
  await refresh();
  expect(writes()).toEqual([]);
});

it('waits for a running answer and for a worker that failed, then replaces the coordinator', async () => {
  let isRunning = true;
  let fails = false;
  net.answer = (request) => {
    if (request.path === '/api/chats/home') return Response.json({ success: true, data: { id: 'home', isRunning } });
    return fails && request.path.endsWith('/coordinator') ? refuse(500, 'Disk is full.') : applying(request);
  };
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await start();
  await waitFor(() => expect(net.sent.some((r) => r.path === '/api/chats/home')).toBe(true));
  expect(writes()).toEqual([]);
  isRunning = false;
  fails = true;
  await refresh();
  await waitFor(() => expect(writes()).toHaveLength(1));
  await waitFor(() => expect(console.warn).toHaveBeenCalled());
  fails = false;
  await refresh();
  await waitFor(() => expect(net.bots.local.coordinatorRevision).toBe(REVISION));
});

it('replaces the coordinator first on the worker its conversation went to, and lets the next one start anywhere', async () => {
  pinConversation(coordinatorSlot(origin), { workerId: 'studio', projectId: 'sp', chatId: 'home' });
  studioIs(true);
  await start();
  await waitFor(() => expect(writes().map((r) => r.worker)).toEqual(['studio', 'local']));
  await waitFor(() => expect(usePlacement.getState().pins).toEqual({}));
});

it('waits for a permission answer before replacing the coordinator', async () => {
  net.answer = (request) =>
    request.path === '/api/chats/home'
      ? Response.json({
          success: true,
          data: { id: 'home', isRunning: false, displayStatus: 'waiting', waitingReason: 'permission' },
        })
      : applying(request);
  await start();
  await waitFor(() => expect(net.sent.some((r) => r.path === '/api/chats/home')).toBe(true));
  expect(writes()).toEqual([]);
  net.answer = applying;
  await refresh();
  await waitFor(() => expect(net.bots.local.coordinatorRevision).toBe(REVISION));
});

it('keeps the pin through a side chat decision and a later archive conflict, then follows the revision', async () => {
  const slot = coordinatorSlot(origin);
  const pin = { workerId: 'studio', projectId: 'sp', chatId: 'home' };
  pinConversation(slot, pin);
  studioIs(true);
  let deciding = true;
  let conflict = true;
  net.answer = (request) => {
    if (request.worker !== 'studio') return applying(request);
    if (request.path === '/api/chats/home')
      return Response.json({ success: true, data: { id: 'home', sideChatId: 'side', sideChatRunning: false } });
    if (request.path === '/api/chats/side')
      return Response.json({ success: true, data: { id: 'side', decisionWaiting: deciding } });
    if (conflict && request.path.endsWith('/coordinator')) return refuse(409, 'The session changed.');
    return applying(request);
  };
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  await start();
  expect(writes()).toEqual([]);
  expect(usePlacement.getState().pins[slot]).toEqual(pin);
  deciding = false;
  await refresh();
  await waitFor(() => expect(writes()).toMatchObject([{ worker: 'studio' }]));
  expect(usePlacement.getState().pins[slot]).toEqual(pin);
  expect(mfToast.info).not.toHaveBeenCalled();
  conflict = false;
  await refresh();
  await waitFor(() => expect(usePlacement.getState().pins[slot]).toBeUndefined());
  expect(writes().map((r) => r.worker)).toEqual(['studio', 'studio', 'local']);
  expect(net.bots.studio.coordinatorRevision).toBe(REVISION);
  expect(net.bots.local.coordinatorRevision).toBe(REVISION);
});

it('rechecks the coordinator on refresh if its side chat disappeared during preflight', async () => {
  net.answer = (request) => {
    if (request.path === '/api/chats/home')
      return Response.json({ success: true, data: { id: 'home', sideChatId: 'side' } });
    if (request.path === '/api/chats/side') return refuse(404, 'Chat deleted.');
    return applying(request);
  };
  await start();
  expect(writes()).toEqual([]);
  net.answer = applying;
  await refresh();
  await waitFor(() => expect(net.bots.local.coordinatorRevision).toBe(REVISION));
});

it('follows the revision on a project worker where the member opened a copy', async () => {
  setActiveDaemon({
    id: 'workspace:desk',
    kind: 'remote',
    label: 'Desk',
    baseUrl: 'https://studio.example',
    token: 't',
  });
  await start();
  act(() => rememberWorkspace({ id: 'w', workspaceId: 'desk', projectId: 'north', name: 'Desk' }));
  await waitFor(() => expect(net.bots.studio.coordinatorRevision).toBe(REVISION));
});

it('follows the revision when the pinned coordinator chat was deleted', async () => {
  pinConversation(coordinatorSlot(origin), { workerId: 'studio', projectId: 'sp', chatId: 'home' });
  studioIs(true);
  net.answer = (request) =>
    request.worker === 'studio' && request.path === '/api/chats/home'
      ? refuse(404, 'Chat deleted.')
      : applying(request);
  await start();
  await waitFor(() => expect(net.bots.local.coordinatorRevision).toBe(REVISION));
  expect(net.bots.studio.coordinatorRevision).toBe(REVISION);
  expect(usePlacement.getState().pins).toEqual({});
});
