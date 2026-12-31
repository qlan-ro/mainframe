/** Every paired worker's sessions in one sidebar: what shows, what a click opens, and where a change goes. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { resetHostForTesting } from '@/lib/host';
import { mfToast } from '@/lib/toast';
import { forgetWorkers } from '@/lib/unsent-shelf';
import { useSessionFilters } from '@/store/session-filters';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useDirectory } from '../../projects/bot-listings';
import { useRecentChats } from '../../recent-chats/recent-chats';
import { endTurn } from '../navigation-turn';
import { resetWorkerRetries } from '../runtime/worker-feed';
import { useWorkerSessions } from '../runtime/worker-sessions';
import { chat, installWorkers, internet, project, show, workers } from './workers-fixture';

const { local, studio, den } = workers;

/** The same project name and the same chat id on both paired workers. */
function stock() {
  local.projects = [project('p-local', 'Northwind')];
  local.chats = [chat('own', 'Own work', 'p-local', 20)];
  studio.projects = [project('p-studio', 'Northwind')];
  studio.chats = [chat('c1', 'Studio landing page', 'p-studio', 10), chat('c2', 'Studio budget', 'p-studio', 40)];
  den.projects = [project('p-den', 'northwind'), project('p-garden', 'Garden')];
  den.chats = [chat('c1', 'Den research', 'p-den', 30), chat('g1', 'Seed list', 'p-garden', 5)];
}

beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  forgetWorkers(() => true);
  endTurn();
  resetWorkerRetries();
  useDirectory.setState({ entries: new Map() });
  useSessionFilters.setState({ groupBy: 'project' });
  useWorkerSessions.setState({ workers: {} });
  useRecentChats.setState({ chats: [] });
  useSidebarPrefs.setState({
    folded: { 'p-local': false, 'p-garden': false },
    pinnedProjects: [],
    hiddenProjects: [],
    families: {},
  });
  await installWorkers();
  stock();
});
afterEach(() => {
  cleanup();
  vi.runOnlyPendingTimers();
  resetHostForTesting();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const ROW = /^(sessions-row|worker-session-(studio|den|local)-\w+)$/;
const titles = () =>
  screen.getAllByTestId(ROW).map((row) => within(row).getByText(/^(Own|Studio|Den|Seed)/).textContent);
const rowOf = (workerId: string, id: string) => screen.findByTestId(`worker-session-${workerId}-${id}`);
const statusOf = (row: HTMLElement) => within(row).queryByTestId('sessions-row-status')?.dataset.status;
const onScreen = () => screen.getByTestId('on-screen').textContent;
const selected = () => document.querySelector('li[data-active="true"]');
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

async function ready() {
  const view = show();
  await rowOf('studio', 'c1');
  await rowOf('den', 'c1');
  await waitFor(() => expect(onScreen()).toBe('local/own'));
  return view;
}

it('lists one project under one name, with every worker’s sessions in order of activity', async () => {
  await ready();
  expect(screen.getAllByTestId(/^project-home-/).map((el) => el.dataset.testid)).toEqual([
    'project-home-p-garden',
    'project-home-p-local',
  ]);
  expect(titles()).toEqual(['Seed list', 'Studio landing page', 'Own work', 'Den research', 'Studio budget']);
});

it.each<['project' | 'status', string]>([
  ['project', 'Finch'],
  ['status', 'Northwind / Finch'],
])('names a working specialist on any worker in a list grouped by %s', async (groupBy, name) => {
  const finch = (projectId: string) =>
    chat('finch', 'Finch', projectId, 1, { displayStatus: 'working', isRunning: true });
  for (const [worker, id] of [
    [local, 'p-local'],
    [studio, 'p-studio'],
  ] as const) {
    worker.chats = [...worker.chats, finch(id)];
    worker.bots = [{ id: `bot-${id}`, name: 'Finch', chatId: 'finch' } as ProjectBot];
  }
  useDirectory.setState({ entries: new Map([['p-local', { loading: false, data: { bots: local.bots } as never }]]) });
  useSessionFilters.setState({ groupBy });
  show();
  const own = () => screen.getAllByTestId('sessions-row').find((row) => row.dataset.chatId === 'finch')!;
  await waitFor(() => expect(within(own()).getByTestId('sessions-row-title')).toHaveTextContent(name));
  await waitFor(async () => expect((await rowOf('studio', 'finch')).textContent).toContain(name));
  expect(screen.queryAllByText('Northwind / Finch')).toHaveLength(groupBy === 'status' ? 2 : 0);
});

it('follows a change on another worker from its event stream', async () => {
  await ready();
  const reads = studio.reads;
  act(() => studio.update({ id: 'c1', displayStatus: 'working', isRunning: true }));
  expect(statusOf(await rowOf('studio', 'c1'))).toBe('running');
  expect(statusOf(await rowOf('den', 'c1'))).toBe('idle');
  expect(studio.reads).toBe(reads);
});

it('counts what waits on every worker it can reach, on Home and in a folded project', async () => {
  useSidebarPrefs.setState({ folded: {}, activityInFolded: false });
  studio.update({ id: 'c1', displayStatus: 'waiting' });
  den.update({ id: 'c1', displayStatus: 'waiting' });
  show();
  await waitFor(() => expect(screen.getByTestId('sidebar-home-waiting')).toHaveTextContent('2 waiting'));
  expect(screen.getByTestId('project-status-p-local')).toHaveAccessibleName(/^2 waiting in /);

  act(() => studio.goOffline());
  await waitFor(() => expect(screen.getByTestId('sidebar-home-waiting')).toHaveTextContent('1 waiting'));
});

it('keeps an offline worker’s sessions grey, asks it less and less, and marks what ended once it answers', async () => {
  await ready();
  act(() => studio.goOffline());
  await waitFor(async () => expect(statusOf(await rowOf('studio', 'c1'))).toBe('offline'));
  expect(titles()).toContain('Studio budget');
  expect(statusOf(await rowOf('den', 'c1'))).toBe('idle');

  const asked = vi.spyOn(studio, 'answer');
  await pass(60_000);
  expect(asked.mock.calls.filter(([, path]) => path === '/api/chats').length).toBeLessThanOrEqual(4);
  studio.online = true;
  studio.chats = [{ ...chat('c1', 'Studio landing page', 'p-studio', 0), unreadAt: '2026-12-30T12:50:00.000Z' }];
  await pass(60_000);
  await waitFor(async () => expect(statusOf(await rowOf('studio', 'c1'))).toBe('unread'));
  expect(titles()).not.toContain('Studio budget');
});

it('shows a worker that was offline from the start as it was last seen', async () => {
  const first = await ready();
  await pass(3000);
  first.unmount();
  studio.online = false;
  useWorkerSessions.setState({ workers: {} });
  const { workers: saved } = JSON.parse(localStorage.getItem('mf:worker-sessions')!);
  expect(JSON.stringify(saved)).not.toContain('token');
  useWorkerSessions.setState({
    workers: { studio: { ...saved.studio, online: false } },
  });
  show();
  expect(statusOf(await rowOf('studio', 'c1'))).toBe('offline');
});

it('lists a chat that moved once, wherever this window looks from', async () => {
  studio.chats.push(chat('copy', 'Own plan', 'p-studio', 15));
  local.chats.push(chat('gone', 'Own plan', 'p-local', 25, { moved: { to: 'worker:s', chatId: 'copy' } }));
  await ready();
  const copies = () => titles().filter((title) => title === 'Own plan');
  expect(copies()).toEqual(['Own plan']);
  fireEvent.click(await rowOf('studio', 'copy'));
  await waitFor(() => expect(onScreen()).toBe('studio/copy'));
  expect(copies()).toEqual(['Own plan']);
  expect(screen.queryByTestId('worker-session-local-gone')).toBeNull();
});

it.each([
  ['a move that isn’t finished', 'worker:s', 'Moving'],
  ['a chat a person has', 'member:m', 'Handed off'],
])('keeps %s in the list and says so', async (_, to, says) => {
  local.chats = [chat('own', 'Own work', 'p-local', 20, { moved: { to } })];
  await ready();
  const status = (row: HTMLElement) => within(row).getByTestId('sessions-row-status').textContent;
  expect(status(screen.getByTestId('sessions-row'))).toBe(says);
  fireEvent.click(await rowOf('studio', 'c1'));
  await waitFor(() => expect(onScreen()).toBe('studio/c1'));
  expect(status(await rowOf('local', 'own'))).toBe(says);
});

it('follows the workers while the window is hidden, for their banners', async () => {
  await ready();
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
  const reads = den.reads;
  await pass(60_000);
  expect(den.reads).toBeGreaterThan(reads);
  hidden.mockRestore();
});

it.each([
  ['studio', 'Studio landing page'],
  ['den', 'Den research'],
])('opens the session on %s when both workers have a chat with that id', async (workerId, title) => {
  await ready();
  fireEvent.click(await rowOf(workerId, 'c1'));
  await waitFor(() => expect(onScreen()).toBe(`${workerId}/c1`));
  expect(selected()).toHaveTextContent(title);
  // What was here a moment ago is still listed, now as another worker's.
  expect(await rowOf('local', 'own')).toBeInTheDocument();
});

it('ends on the last of two clicks, however long the first takes', async () => {
  await ready();
  const answer = studio.hold('/api/chats/c1');
  fireEvent.click(await rowOf('studio', 'c1'));
  expect(selected()).toHaveTextContent('Studio landing page');
  fireEvent.click(await rowOf('den', 'c1'));
  await waitFor(() => expect(onScreen()).toBe('den/c1'));
  answer();
  await pass(2000);
  expect(onScreen()).toBe('den/c1');
});

it('stays on this worker when one of its own sessions is picked before the switch', async () => {
  local.chats.push(chat('own2', 'Own notes', 'p-local', 50));
  await ready();
  const answer = studio.hold('/api/chats/c1');
  fireEvent.click(await rowOf('studio', 'c1'));
  fireEvent.click(screen.getByText('Own notes'));
  answer();
  await pass(2000);
  expect(onScreen()).toBe('local/own2');
  expect(getActiveDaemon().id).toBe('local');
});

it('opens nothing when the worker no longer has the session in that project', async () => {
  await ready();
  studio.chats = [chat('c1', 'Something else', 'other', 1)];
  fireEvent.click(await rowOf('studio', 'c1'));
  await pass(2000);
  expect(onScreen()).toBe('local/own');
});

it('gives a session on an offline worker its page, and opens the session when the worker is back', async () => {
  const said = vi.spyOn(mfToast, 'error');
  den.chats[1]!.displayStatus = 'working';
  await ready();
  act(() => den.goOffline());
  await waitFor(async () => expect(statusOf(await rowOf('den', 'c1'))).toBe('offline'));
  fireEvent.click(await rowOf('den', 'c1'));
  expect(await screen.findByTestId('away-session')).toHaveTextContent(
    /^Den hasn’t answered since \d.*1 agent was working then\. It may be asleep, switched off or without internet\.$/,
  );
  expect(screen.getByTestId('sidebar-offline')).toHaveTextContent('Den is offline');
  internet.on = false;
  await pass(60_000);
  expect(screen.getByTestId('away-session')).toHaveTextContent(
    'This Mac has no internet1 agent was working on Den, and can go on without you. This opens when you are back online.',
  );
  expect(screen.getByTestId('sidebar-offline')).toHaveTextContent('No internet');
  internet.on = true;
  expect(selected()).toHaveTextContent('Den research');
  expect(getActiveDaemon().id).toBe('local');
  den.online = true;
  await pass(60_000);
  await waitFor(() => expect(onScreen()).toBe('den/c1'));
  expect(screen.queryByTestId('away-session')).toBeNull();
  expect(said).not.toHaveBeenCalled();
});

it('goes back across workers with ⌃⇥', async () => {
  await ready();
  fireEvent.click(await rowOf('den', 'c1'));
  await waitFor(() => expect(onScreen()).toBe('den/c1'));
  await rowOf('local', 'own');
  fireEvent.keyDown(window, { code: 'Tab', key: 'Tab', ctrlKey: true });
  await waitFor(() => expect(onScreen()).toBe('local/own'));
});

it('keeps what was typed in every session and in a new one until the person is back from another worker', async () => {
  local.chats.push(chat('own2', 'Own notes', 'p-local', 50));
  await ready();
  const message = () => screen.getByTestId<HTMLInputElement>('message');
  const type = (value: string) => fireEvent.change(message(), { target: { value } });
  type('Half a thought');
  fireEvent.click(screen.getByText('Own notes'));
  await waitFor(() => expect(onScreen()).toBe('local/own2'));
  type('Another half');
  fireEvent.click(screen.getByTestId('sidebar-action-new-thread'));
  await waitFor(() => expect(onScreen()).toBe('local/draft'));
  type('A new idea');

  fireEvent.click(await rowOf('den', 'c1'));
  await waitFor(() => expect(onScreen()).toBe('den/c1'));
  expect(message().value).toBe('');
  type('To the garden');
  fireEvent.click(await rowOf('local', 'own'));
  await waitFor(() => expect(onScreen()).toBe('local/own'));
  await waitFor(() => expect(message().value).toBe('Half a thought'));
  fireEvent.click(screen.getByText('Own notes'));
  await waitFor(() => expect(message().value).toBe('Another half'));
  fireEvent.click(screen.getByTestId('sidebar-action-new-thread'));
  await waitFor(() => expect(onScreen()).toBe('local/draft'));
  await waitFor(() => expect(message().value).toBe('A new idea'));
  fireEvent.click(await rowOf('den', 'c1'));
  await waitFor(() => expect(message().value).toBe('To the garden'));
});

it.each([
  ['pin', 'PATCH /api/chats/c1/pinned {"pinned":true}'],
  ['archive', 'POST /api/chats/c1/archive-idle'],
])('sends %s to the worker that has the session', async (action, request) => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await ready();
  fireEvent.contextMenu(await rowOf('den', 'c1'));
  await user.click(await screen.findByTestId(`worker-session-ctx-${action}`));
  if (action === 'archive') await pass(6100);
  await waitFor(() => expect(den.changes).toEqual([expect.stringContaining(request)]));
  expect([...local.changes, ...studio.changes]).toEqual([]);
  if (action === 'archive') await waitFor(() => expect(titles()).not.toContain('Den research'));
  expect(titles()).toContain('Studio landing page');
});

it('renames the session on its own worker', async () => {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await ready();
  fireEvent.contextMenu(await rowOf('den', 'c1'));
  await user.click(await screen.findByTestId('worker-session-ctx-rename'));
  const field = await screen.findByTestId('sessions-rename-input');
  await user.clear(field);
  await user.type(field, 'Den findings{Enter}');
  await waitFor(() => expect(den.changes).toEqual(['RENAME c1 Den findings']));
  await waitFor(() => expect(titles()).toContain('Den findings'));
  expect([...local.changes, ...studio.changes]).toEqual([]);
});

it('offers no change to a session whose worker is offline', async () => {
  await ready();
  act(() => den.goOffline());
  await waitFor(async () => expect(statusOf(await rowOf('den', 'c1'))).toBe('offline'));
  fireEvent.contextMenu(await rowOf('den', 'c1'));
  expect(await screen.findByRole('menu')).toHaveTextContent('Den is offline');
  expect(screen.queryAllByTestId(/^worker-session-ctx-(pin|rename|tags|archive)$/)).toEqual([]);
});
