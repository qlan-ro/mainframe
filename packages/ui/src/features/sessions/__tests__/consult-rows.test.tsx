/** A bot's answer to an @mention lives in the session that asked: no row and no dot of its own, on any worker. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Chat, DaemonEvent } from '@qlan-ro/mainframe-types';
import { daemonWs } from '@/lib/daemon/ws-client';
import { resetHostForTesting } from '@/lib/host';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useUnreadStore } from '@/store/unread-store';
import { useConsultChats } from '../../projects/consults/consult-chats';
import { waitingElsewhere } from '../../needs-you/needs-you';
import { endTurn } from '../navigation-turn';
import { resetWorkerRetries } from '../runtime/worker-feed';
import { useWorkerSessions } from '../runtime/worker-sessions';
import { type FakeWorker } from './fake-worker';
import { chat, installWorkers, project, show, workers } from './workers-fixture';

const { local, studio } = workers;

beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  endTurn();
  resetWorkerRetries();
  useWorkerSessions.setState({ workers: {} });
  useConsultChats.setState({ asking: {} });
  useUnreadStore.setState({ unread: new Set() });
  useSidebarPrefs.setState({
    folded: { 'p-local': false, 'p-studio': false },
    pinnedProjects: [],
    hiddenProjects: [],
    families: {},
  });
  await installWorkers();
  daemonWs.setPort(4100);
  daemonWs.connect();
  local.projects = [project('p-local', 'Storefront')];
  local.chats = [
    chat('open', 'On screen', 'p-local', 1),
    chat('asked', 'Is the total right?', 'p-local', 5),
    chat('answer', 'Reviewer consult', 'p-local', 4, { askedByChatId: 'asked' }),
  ];
  studio.projects = [project('p-studio', 'Docs')];
  studio.chats = [
    chat('asked', 'Which date?', 'p-studio', 5),
    chat('answer', 'Editor consult', 'p-studio', 4, { askedByChatId: 'asked' }),
  ];
});
afterEach(() => {
  cleanup();
  daemonWs.disconnect();
  vi.runOnlyPendingTimers();
  resetHostForTesting();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const statusOf = (title: string) =>
  within(screen.getByText(title).closest('li')!).queryByTestId('sessions-row-status')?.dataset.status;
function push(worker: FakeWorker, change: Partial<Chat>, reason?: 'completed') {
  worker.chats = worker.chats.map((c) => (c.id === 'answer' ? { ...c, ...change } : c));
  const answer = worker.chats.find((c) => c.id === 'answer')!;
  act(() => worker.send({ type: 'chat.updated', chat: answer, reason } as DaemonEvent));
}

it.each([
  ['this worker', local, 'Is the total right?', 'Reviewer consult'],
  ['another worker', studio, 'Which date?', 'Editor consult'],
])('puts an answer on %s under the session that asked', async (_where, worker, asked, title) => {
  show();
  await screen.findByText(asked);
  await waitFor(() => expect(screen.getByTestId('on-screen').textContent).toBe('local/open'));
  await waitFor(() => expect(worker.sockets.size).toBeGreaterThan(0));
  expect(screen.queryByText(title)).toBeNull();

  push(worker, { displayStatus: 'idle', unreadAt: '2026-12-30T12:50:00.000Z' }, 'completed');
  await waitFor(() => expect(statusOf(asked)).toBe('unread'));
  expect(screen.queryByText(title)).toBeNull();

  push(worker, { displayStatus: 'waiting' });
  expect(await screen.findByText(title)).toBeInTheDocument();
});

it('says that the session that asked needs the person while its bot does, and lists the bot nowhere', async () => {
  show();
  const asked = 'Is the total right?';
  await screen.findByText(asked);
  await waitFor(() => expect(local.sockets.size).toBeGreaterThan(0));
  local.chats = local.chats.map((c) => (c.id === 'asked' ? { ...c, delegatedWaiting: true } : c));
  act(() => local.send({ type: 'chat.updated', chat: local.chats.find((c) => c.id === 'asked')! } as DaemonEvent));
  push(local, { displayStatus: 'waiting' });
  await waitFor(() => expect(statusOf(asked)).toBe('needs-you'));
  expect(screen.queryByText('Reviewer consult')).toBeNull();
});

it('keeps a bot’s request on another worker in the session that asked, and its answer after that', async () => {
  show();
  const asked = 'Which date?';
  await screen.findByText(asked);
  await waitFor(() => expect(studio.sockets.size).toBeGreaterThan(0));
  const listed = () => waitingElsewhere(useWorkerSessions.getState().workers, 'local').map((item) => item.session.id);
  act(() => studio.update({ id: 'asked', delegatedWaiting: true }));
  push(studio, { displayStatus: 'waiting' });
  expect(listed()).toEqual(['asked']);

  act(() => studio.update({ id: 'asked', delegatedWaiting: false }));
  push(studio, { displayStatus: 'idle', unreadAt: '2026-12-30T12:50:00.000Z' }, 'completed');
  await act(() => vi.advanceTimersByTimeAsync(2000));
  await waitFor(() => expect(statusOf(asked)).toBe('unread'));
  expect(screen.queryByText('Editor consult')).toBeNull();
});

it('gives an answer its own row and dot once the session that asked is archived', async () => {
  studio.chats = studio.chats.map((c) => (c.id === 'asked' ? { ...c, status: 'archived' } : c));
  show();
  await screen.findByText('Editor consult');
  await waitFor(() => expect(studio.sockets.size).toBeGreaterThan(0));
  push(studio, { displayStatus: 'idle', unreadAt: '2026-12-30T12:50:00.000Z' }, 'completed');
  await waitFor(() => expect(statusOf('Editor consult')).toBe('unread'));
});

it('marks nothing unread while the session that asked is on screen', async () => {
  show();
  fireEvent.click(await screen.findByText('Is the total right?'));
  await waitFor(() => expect(screen.getByTestId('on-screen').textContent).toBe('local/asked'));
  push(local, { displayStatus: 'idle', unreadAt: '2026-12-30T12:50:00.000Z' }, 'completed');
  expect([...useUnreadStore.getState().unread]).toEqual([]);
  expect(screen.queryByText('Reviewer consult')).toBeNull();
});

it('lists an answer again once the session that asked is gone', async () => {
  local.chats = local.chats.flatMap((c) => (c.id === 'asked' ? [] : { ...c, askedByChatId: undefined }));
  show();
  expect(await screen.findByText('Reviewer consult')).toBeInTheDocument();
});
