/** What the sidebar knows of a worker that isn’t active, and what it asks that worker for. */
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { resetHostForTesting } from '@/lib/host';
import { useSessionFilters } from '@/store/session-filters';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useDirectory } from '../../projects/bot-listings';
import { endTurn } from '../navigation-turn';
import { resetWorkerRetries } from '../runtime/worker-feed';
import { recordBot, useWorkerSessions } from '../runtime/worker-sessions';
import { chat, installWorkers, project, show, workers } from './workers-fixture';

const { local, studio } = workers;
const BOTS_OF_WEB = '/api/projects/web-studio/bots';

const bot = (id: string, chatId: string | null = null) =>
  ({ id, name: id, chatId, coordinator: false, face: 'pip', shared: false, removedAt: null }) as ProjectBot;

/** The same project on Studio, with these bots. */
function onStudio(...bots: ProjectBot[]) {
  studio.projects = [project('web-studio', 'Web')];
  studio.botsIn = { 'web-studio': bots, [NO_PROJECT]: [] };
}

beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  endTurn();
  resetWorkerRetries();
  useDirectory.setState({ entries: new Map() });
  useSessionFilters.setState({ groupBy: 'project' });
  useWorkerSessions.setState({ workers: {} });
  useSidebarPrefs.setState({ folded: { web: false }, pinnedProjects: [], hiddenProjects: [] });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 290, 36));
  await installWorkers();
  local.projects = [project('web', 'Web')];
  local.chats = [chat('own', 'Own work', 'web', 0)];
  studio.chats = [chat('c1', 'Studio budget', 'web-studio', 10)];
});
afterEach(() => {
  cleanup();
  vi.runOnlyPendingTimers();
  resetHostForTesting();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const names = () =>
  within(screen.getByRole('group', { name: 'Bots of Web' }))
    .getAllByRole('button')
    .map((face) => face.getAttribute('aria-label'));
const rowOf = (id: string) => screen.queryByTestId(`worker-session-studio-${id}`);
const statusOf = (id: string) => within(rowOf(id)!).getByTestId('sessions-row-status').dataset.status;
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** Studio is read, and once more after its events came in. */
async function ready() {
  show();
  await waitFor(() => expect(names()).toEqual(['Finch']));
  await pass(3000);
}
/** An event that has the sessions read again. */
const somethingHappens = () => act(() => studio.send({ type: 'chat.ended', chatId: 'c1' } as never));
const talk = chat('talk', 'Finch’s chat', 'web-studio', 0);
const startFinch = () => {
  studio.chats = [...studio.chats, talk];
  studio.botsIn['web-studio'] = [bot('Finch', 'talk')];
};

it('follows a bot that another device renamed, made or removed on a worker that isn’t active', async () => {
  onStudio(bot('Finch'), bot('Iris'));
  show();
  await waitFor(() => expect(names()).toEqual(['Finch', 'Iris']));
  onStudio({ ...bot('Finch'), name: 'Robin' }, bot('Wren'));
  await pass(61_000);
  expect(names()).toEqual(['Robin', 'Wren']);
});

it('keeps a bot renamed here while its worker’s older list was still on its way', async () => {
  onStudio(bot('Finch'));
  show();
  await waitFor(() => expect(names()).toEqual(['Finch']));
  studio.chats = [chat('new', 'Read later', 'web-studio', 1)];
  const answer = studio.hold(BOTS_OF_WEB);
  await pass(61_000);
  const renamed = { ...bot('Finch'), name: 'Robin' };
  act(() => recordBot('studio', 'web-studio', renamed));
  answer();
  await screen.findByText('Read later');
  expect(names()).toEqual(['Robin']);
  // What the worker has now is read again soon, not at the next slow refresh.
  onStudio(renamed, bot('Wren'));
  await pass(3000);
  expect(names()).toEqual(['Robin', 'Wren']);
});

it('reads the bots of projects again once a minute, however often a session changes', async () => {
  onStudio(bot('Finch'));
  await ready();
  const asked = vi.spyOn(studio, 'answer');
  const count = (path: string) => asked.mock.calls.filter(([, asks]) => asks === path).length;
  // An automation's chat is never listed.
  const run = chat('run', 'Nightly', 'web-studio', 0, { automationRunId: 'r1' });
  for (let i = 0; i < 5; i++) {
    somethingHappens();
    act(() => studio.send({ type: 'chat.updated', chat: run } as never));
    await pass(10_000);
  }
  expect(count('/api/chats')).toBe(5);
  expect(count(`/api/projects/${NO_PROJECT}/bots`)).toBe(5);
  expect(count(BOTS_OF_WEB)).toBe(0);
  await pass(10_000);
  expect(count(BOTS_OF_WEB)).toBe(1);
});

it.each([
  [
    'between two reads of its bots',
    async () => {
      startFinch();
      somethingHappens();
    },
  ],
  [
    'after its bots were read and before its sessions were',
    async () => {
      const answer = studio.hold('/api/chats');
      await pass(60_000);
      startFinch();
      act(() => studio.send({ type: 'chat.created', chat: talk } as never));
      answer();
    },
  ],
])('lists no row for a bot’s chat that another device started %s', async (_when, start) => {
  onStudio(bot('Finch'));
  await ready();
  await start();
  studio.chats = [...studio.chats, chat('new', 'Later work', 'web-studio', 0)];
  await pass(5000);
  expect(rowOf('new')).toBeVisible();
  expect(rowOf('talk')).toBeNull();
});

it('keeps what a session said while the bots were still being read', async () => {
  onStudio(bot('Finch'));
  await ready();
  const answer = studio.hold(BOTS_OF_WEB);
  await pass(60_000);
  act(() => studio.update({ id: 'c1', displayStatus: 'waiting' }));
  expect(statusOf('c1')).toBe('needs-you');
  answer();
  await pass(100);
  expect(statusOf('c1')).toBe('needs-you');
});

it('shows a worker as offline that went away while its bots were being read', async () => {
  onStudio(bot('Finch'));
  await ready();
  const answer = studio.hold(BOTS_OF_WEB);
  await pass(60_000);
  const online: boolean[] = [];
  act(() => studio.goOffline());
  const stop = useWorkerSessions.subscribe(({ workers }) => online.push(workers.studio!.online));
  answer();
  await waitFor(() => expect(statusOf('c1')).toBe('offline'));
  stop();
  expect(online).not.toContain(true);
});
