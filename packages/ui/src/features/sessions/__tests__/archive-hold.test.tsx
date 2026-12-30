import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resetHostForTesting } from '@/lib/host';
import { mfToast } from '@/lib/toast';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useArchivePrompt } from '../runtime/archive-confirm-bridge';
import { useWorkerSessions } from '../runtime/worker-sessions';
import { chat, installWorkers, project, show, workers } from './workers-fixture';

const { local, den } = workers;
const current = () => screen.getByTestId('on-screen').textContent;
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const ARCHIVED = `POST /api/chats/own/archive-idle ${JSON.stringify({
  expectedUpdatedAt: chat('own', 'Plans', 'p', 20).updatedAt,
  sideChat: null,
  keepWorktree: null,
})}`;

beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  useWorkerSessions.setState({ workers: {} });
  useSidebarPrefs.setState({ folded: { p: false, q: false }, hiddenProjects: [] });
  await installWorkers();
  local.projects = [project('p', 'Garden')];
  local.chats = [chat('own', 'Plans', 'p', 20)];
  den.projects = [project('q', 'Studio')];
  den.chats = [chat('other', 'Ideas', 'q', 30)];
});

afterEach(() => {
  cleanup();
  useArchivePrompt.getState().resolve('cancel');
  vi.clearAllTimers();
  resetHostForTesting();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function archive(remote = false) {
  show();
  const other = await screen.findByTestId('worker-session-den-other');
  await waitFor(() => expect(current()).toBe('local/own'));
  fireEvent.contextMenu(remote ? other : screen.getByTestId('sessions-row'));
  fireEvent.click(await screen.findByTestId(remote ? 'worker-session-ctx-archive' : 'sessions-ctx-archive'));
  await pass(50);
}

it.each([false, true])('leaves immediately and opens again on Undo (switch workers %s)', async (switchWorker) => {
  const toast = vi.spyOn(mfToast, 'info');
  await archive();
  expect(current()).toBe('local/draft');
  if (switchWorker) {
    fireEvent.click(await screen.findByTestId('worker-session-den-other'));
    await waitFor(() => expect(current()).toBe('den/other'));
  }
  const undo = toast.mock.calls[toast.mock.calls.length - 1]?.[1]?.action;
  await act(async () => undo!.onClick());
  await waitFor(() => expect(current()).toBe('local/own'));
  await pass(6100);
  expect(local.changes).toEqual([]);
});

it('archives on the original worker after switching away', async () => {
  await archive();
  fireEvent.click(await screen.findByTestId('worker-session-den-other'));
  await waitFor(() => expect(current()).toBe('den/other'));
  expect(local.changes).toEqual([]);
  await pass(6100);
  expect(local.changes).toEqual([ARCHIVED]);
  expect(den.changes).toEqual([]);
});

it.each([false, true])('keeps a session that finished another turn during Undo (remote %s)', async (remote) => {
  await archive(remote);
  const worker = remote ? den : local;
  worker.chats[0]!.updatedAt = new Date().toISOString();
  await pass(6100);
  expect(worker.changes).toEqual([]);
});

it.each([false, true])('asks before stopping a running side chat (remote %s)', async (remote) => {
  (remote ? den : local).chats[0]!.sideChatRunning = true;
  await archive(remote);
  expect(useArchivePrompt.getState().pending?.busy).toBe(true);
});

it('keeps the session if its side chat ran and finished during Undo', async () => {
  await archive(true);
  act(() => den.update({ id: 'other', sideChatRunning: true }));
  await pass(200);
  act(() => den.update({ id: 'other', sideChatRunning: false }));
  await pass(6100);
  expect(den.changes).toEqual([]);
  expect(screen.getByTestId('worker-session-den-other')).toBeInTheDocument();
});

it.each([false, true])('keeps a side chat that was used with no word of it (remote %s)', async (remote) => {
  const worker = remote ? den : local;
  worker.chats[0]!.sideChatId = 'aside';
  worker.chats.push(
    chat('aside', 'Aside', worker.projects[0]!.id, 40, { temporary: true, parentChatId: worker.chats[0]!.id }),
  );
  await archive(remote);
  await pass(1000);
  worker.chats[1]!.updatedAt = new Date().toISOString();
  await pass(6100);
  expect(worker.chats[0]!.status).toBe('active');
});

function withSideChat(worker: typeof local) {
  const parent = worker.chats[0]!;
  parent.sideChatId = 'aside';
  const side = chat('aside', 'Aside', parent.projectId, 40, { temporary: true, parentChatId: parent.id });
  worker.chats.push(side);
  return { parent, side };
}

it.each([
  [false, '/api/chats/aside', 100],
  [true, '/api/chats/aside', 100],
  [false, '/api/chats/own/archive-idle', 6100],
  [true, '/api/chats/other/archive-idle', 6100],
])('keeps a side chat that changed before the worker was asked (remote %s, %s)', async (remote, request, wait) => {
  const worker = remote ? den : local;
  const { parent, side } = withSideChat(worker);
  const release = worker.hold(request);
  await archive(remote);
  await pass(wait);
  side.updatedAt = new Date().toISOString();
  release();
  await pass(6100);
  expect(parent.status).toBe('active');
});

it.each([false, true])(
  'archives nothing on a worker that does not say when the side chat changed (remote %s)',
  async (remote) => {
    const toast = vi.spyOn(mfToast, 'error');
    const worker = remote ? den : local;
    worker.old = true;
    const { parent } = withSideChat(worker);
    await archive(remote);
    await pass(6100);
    expect(parent.status).toBe('active');
    expect(toast.mock.lastCall?.[1]?.description).toContain('Update Mainframe on it');
  },
);

it.each([false, true])(
  'asks first once the worker said that something started meanwhile (remote %s)',
  async (remote) => {
    const worker = remote ? den : local;
    await archive(remote);
    worker.chats[0]!.sideChatRunning = true;
    await pass(6100);
    expect(worker.changes).toEqual([]);
    fireEvent.contextMenu(remote ? screen.getByTestId('worker-session-den-other') : screen.getByTestId('sessions-row'));
    fireEvent.click(await screen.findByTestId(remote ? 'worker-session-ctx-archive' : 'sessions-ctx-archive'));
    await pass(50);
    expect(useArchivePrompt.getState().pending?.busy).toBe(true);
  },
);

it('keeps the row out of the list after the archive completes', async () => {
  await archive();
  await pass(6100);
  expect(local.changes).toEqual([ARCHIVED]);
  expect(screen.queryByTestId('sessions-row')).toBeNull();
});

it.each([false, true])('tells the worker which lost files the person agreed to (remote %s)', async (remote) => {
  const worker = remote ? den : local;
  worker.chats[0]!.worktreePath = '/garden/.worktrees/plans';
  await archive(remote);
  await act(async () =>
    useArchivePrompt.getState().resolve({ deleteWorktree: true, changedCopies: ['.env', 'prod.db'] }),
  );
  await pass(100);
  const path = `/api/chats/${worker.chats[0]!.id}/archive`;
  expect(worker.changes).toEqual([`POST ${path} {"changedCopies":[".env","prod.db"]}`]);
});
