/** The faces of the person's bots in the sidebar: what they say, what a press opens, and what stays when a worker is away. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { faceFromId } from '@qlan-ro/mainframe-client-core/projects/bot-faces';
import { useAuiState } from '@assistant-ui/react';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { resetHostForTesting } from '@/lib/host';
import { mfToast } from '@/lib/toast';
import { useSessionFilters } from '@/store/session-filters';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useDirectBot, useOpenBot } from '../../projects/bot-directory';
import { useDirectory } from '../../projects/bot-listings';
import { BotMenu } from '../../projects/page/BotMenu';
import { endTurn } from '../navigation-turn';
import { resetWorkerRetries } from '../runtime/worker-feed';
import { useWorkerSessions } from '../runtime/worker-sessions';
import { chat, installWorkers, project, show, workers } from './workers-fixture';

const { local, studio, den } = workers;
const waiting = { displayStatus: 'waiting' } as const;
const working = { displayStatus: 'working' } as const;
const unread = { unreadAt: '2026-12-31T10:00:00Z' };

const bot = (id: string, chatId: string | null = null) =>
  ({ id, name: id, chatId, coordinator: false, face: 'pip', shared: false, removedAt: null }) as ProjectBot;
const lead = { ...bot('Coordinator', 'home'), coordinator: true };

/** How wide a row of faces is. A face takes 36 px and there are 4 px to the next one. */
const layout = { width: 290 };

beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  endTurn();
  resetWorkerRetries();
  useDirectory.setState({ entries: new Map() });
  useSessionFilters.setState({ groupBy: 'project' });
  useSessionFilters.getState().clearSessionFilters();
  useWorkerSessions.setState({ workers: {} });
  useSidebarPrefs.setState({ folded: { web: false }, pinnedProjects: [], hiddenProjects: [], activityInFolded: true });
  layout.width = 290;
  const measured = Element.prototype.getBoundingClientRect;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return this.getAttribute('role') === 'group' ? new DOMRect(0, 0, layout.width, 36) : measured.call(this);
  });
  await installWorkers();
  local.projects = [project('web', 'Web')];
  local.chats = [chat('own', 'Own work', 'web', 0), chat('home', 'Coordinator', 'web', 30)];
});
afterEach(() => {
  cleanup();
  vi.runOnlyPendingTimers();
  resetHostForTesting();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const loose = () => screen.getByRole('group', { name: 'Bots without a project' });
const inWeb = () => screen.getByRole('group', { name: 'Bots of Web' });
const names = (row: HTMLElement) =>
  within(row)
    .getAllByRole('button')
    .map((face) => face.getAttribute('aria-label'));
const talks = () => local.changes.filter((change) => change.includes('/conversation'));
const onScreen = () => screen.getByTestId('on-screen').textContent;
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

it('shows each bot once, without its coordinator and without a row for its chat', async () => {
  local.botsIn = { web: [lead, bot('Finch', 'f'), bot('Iris', 'i')], [NO_PROJECT]: [bot('Wren', 'w'), bot('Robin')] };
  local.chats.push(chat('f', 'Finch', 'web', 5, waiting), chat('i', 'Iris', 'web', 6, working));
  local.chats.push(chat('w', 'Wren', 'scratch', 1, { ...unread, noProject: true }));
  local.chats.push(chat('loose', 'A question', 'scratch', 2, { noProject: true }));
  show();
  await waitFor(() => expect(names(inWeb())).toEqual(['Finch, needs you', 'Iris, working']));
  await waitFor(() => expect(names(loose())).toEqual(['Wren, unread', 'Robin', 'New bot']));
  expect(screen.getAllByTestId('sessions-row').map((row) => row.dataset.chatId)).toEqual(['own', 'loose']);
  expect(screen.getAllByRole('group', { name: /^Bots / })).toEqual([loose(), inWeb()]);
});

it('gives a bot without a project a row only while a filter asks for it', async () => {
  local.botsIn = { web: [lead], [NO_PROJECT]: [bot('Wren', 'w'), bot('Robin', 'r')] };
  studio.botsIn = { [NO_PROJECT]: [bot('Finch', 's')] };
  local.chats.push(chat('w', 'Wren', 'scratch', 1, { ...waiting, noProject: true }));
  local.chats.push(chat('r', 'Robin', 'scratch', 1, { ...unread, noProject: true }));
  studio.chats = [chat('s', 'Finch', 'scratch', 2, { ...waiting, noProject: true })];
  show();
  await waitFor(() => expect(names(loose())).toHaveLength(4));
  const rows = () => screen.queryAllByTestId(/^(sessions-row|worker-session-studio-s)$/).map((row) => row.textContent);
  expect(rows()).toEqual([expect.stringContaining('Own work')]);
  act(() => useSessionFilters.getState().toggleStatus('needs-you'));
  await waitFor(() => expect(rows()).toEqual([expect.stringContaining('Wren'), expect.stringContaining('Finch')]));
  expect(screen.getByTestId(`project-home-${NO_PROJECT}`)).toBeVisible();
  act(() => useSessionFilters.getState().clearSessionFilters());
  await waitFor(() => expect(rows()).toEqual([expect.stringContaining('Own work')]));
  expect(screen.queryByTestId(`project-home-${NO_PROJECT}`)).toBeNull();
});

it('opens a bot’s one chat from the keyboard, and starts it only the first time', async () => {
  local.botsIn = { web: [lead, bot('Finch')], [NO_PROJECT]: [] };
  show();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  const face = await screen.findByRole('button', { name: 'Finch' });
  act(() => face.focus());
  await user.keyboard('{Enter}');
  await waitFor(() => expect(onScreen()).toBe('local/talk-Finch'));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Finch' })).toHaveAttribute('aria-current', 'true'));

  fireEvent.click(screen.getByText('Own work'));
  await waitFor(() => expect(onScreen()).toBe('local/own'));
  fireEvent.click(screen.getByRole('button', { name: 'Finch' }));
  await waitFor(() => expect(onScreen()).toBe('local/talk-Finch'));
  expect(local.chats.filter((c) => c.id.startsWith('talk'))).toHaveLength(1);
  expect(talks()[0]).toContain('/api/projects/web/bots/Finch/conversation');
});

it.each([
  { width: 276, shown: 7, more: undefined },
  { width: 275, shown: 5, more: '2 more bots, one needs you' },
  { width: 160, shown: 3, more: '4 more bots, one needs you' },
])('fits $shown faces in $width px and lists the rest', async ({ width, shown, more }) => {
  layout.width = width;
  const ids = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7'];
  local.botsIn = { web: [lead, ...ids.map((id) => bot(id, `c-${id}`))], [NO_PROJECT]: [] };
  local.chats.push(chat('c-b6', 'b6', 'web', 5, unread), chat('c-b7', 'b7', 'web', 5, waiting));
  show();
  await waitFor(() => expect(names(inWeb())).toHaveLength(shown + (more ? 1 : 0)));
  if (!more) return expect(names(inWeb()).pop()).toBe('b7, needs you');
  await waitFor(() => expect(names(inWeb()).pop()).toBe(more));
  fireEvent.keyDown(within(inWeb()).getByTestId('bot-faces-more'), { key: 'Enter' });
  const listed = () => screen.getAllByRole('menuitem').map((item) => item.getAttribute('aria-label'));
  await waitFor(() => expect(listed()).toEqual([...ids.slice(shown, 5), 'b6, unread', 'b7, needs you']));
  fireEvent.click(screen.getByRole('menuitem', { name: 'b7, needs you' }));
  await waitFor(() => expect(onScreen()).toBe('local/c-b7'));
  await waitFor(() =>
    expect(within(inWeb()).getByRole('button', { current: true })).toHaveTextContent(`+${7 - shown}`),
  );
});

it('says only that something is unread while no hidden bot needs the person', async () => {
  layout.width = 80;
  local.botsIn = { web: [lead, bot('b1'), bot('b2'), bot('b3', 'c')], [NO_PROJECT]: [] };
  local.chats.push(chat('c', 'b3', 'web', 5, unread));
  show();
  await waitFor(() => expect(names(inWeb())).toEqual(['b1', '2 more bots, one unread']));
});

it('keeps the bots of a worker that went away, and opens its page for one with a chat', async () => {
  local.botsIn = { [NO_PROJECT]: [bot('Finch')] };
  studio.botsIn = { [NO_PROJECT]: [bot('Finch', 's'), bot('Wren')] };
  den.online = false;
  studio.chats = [chat('s', 'Finch', 'scratch', 1, { ...waiting, noProject: true })];
  show();
  const both = ['Finch on this Mac', 'Finch on Studio, needs you', 'Wren', 'New bot'];
  await waitFor(() => expect(names(loose())).toEqual(both));
  act(() => studio.goOffline());
  const away = ['Finch on this Mac', 'Finch on Studio, offline', 'Wren on Studio, offline', 'New bot'];
  await waitFor(() => expect(names(loose())).toEqual(away));
  fireEvent.click(screen.getByRole('button', { name: 'Finch on Studio, offline' }));
  expect(await screen.findByTestId('away-session')).toHaveTextContent('Studio hasn’t answered since');
  expect(onScreen()).toBe('worker:studio:s');
});

it('gives a bot of an older worker, which sends no face, a face of its own', async () => {
  studio.botsIn = { [NO_PROJECT]: [{ ...bot('Wren'), face: undefined } as never] };
  show();
  const face = await screen.findByRole('button', { name: /^Wren/ });
  expect(face.querySelector('img')).toHaveAttribute('data-face', faceFromId('Wren'));
});

it('has the faces there before a worker answers, as they were last time', async () => {
  local.botsIn = { web: [lead, bot('Finch')], [NO_PROJECT]: [bot('Wren')] };
  const first = show();
  await waitFor(() => expect(names(loose())).toEqual(['Wren', 'New bot']));
  await screen.findByRole('group', { name: 'Bots of Web' });
  first.unmount();
  useDirectory.setState({ entries: new Map() });
  const release = [local.hold('/api/projects/web/bots'), local.hold(`/api/projects/${NO_PROJECT}/bots`)];
  show();
  await screen.findByTestId('project-home-web');
  expect(names(inWeb())).toEqual(['Finch']);
  expect(names(loose())).toEqual(['Wren', 'New bot']);
  release.forEach((go) => go());
});

it.each([
  { has: 'no bot', web: [lead], says: 'Create your first bot' },
  { has: 'only a project’s bot', web: [lead, bot('Finch')], says: 'New bot' },
])('says what the + does while there is $has', async ({ web, says }) => {
  local.botsIn = { web, [NO_PROJECT]: [] };
  const release = local.hold('/api/projects/web/bots');
  show();
  await screen.findByTestId('project-home-web');
  expect(screen.queryByTestId('sidebar-new-bot')).toBeNull();
  release();
  expect(await screen.findByRole('button', { name: says })).toBe(screen.getByTestId('sidebar-new-bot'));
  expect(screen.queryByRole('group', { name: 'Bots without a project' })).toBeNull();
});

it.each([
  ['above the projects', async () => fireEvent.click(await screen.findByTestId('sidebar-new-bot')), 'No project'],
  [
    'in a project’s menu',
    async () => {
      fireEvent.click(screen.getByTestId('project-more-web'));
      fireEvent.click(await screen.findByRole('menuitem', { name: 'New bot…' }));
    },
    'This project',
  ],
])('starts a new bot from %s with the right place', async (_where, press, place) => {
  local.botsIn = { web: [lead], [NO_PROJECT]: [] };
  show();
  await waitFor(() => expect(onScreen()).toBe('local/own'));
  await press();
  expect(await screen.findByRole('dialog', { name: 'New bot' })).toBeVisible();
  expect(screen.getByRole('radio', { name: place })).toBeChecked();
});

it('keeps a new bot’s form open when a first bot turns up on another worker', async () => {
  local.botsIn = { web: [lead], [NO_PROJECT]: [] };
  studio.botsIn = { [NO_PROJECT]: [bot('Wren')] };
  const release = studio.hold(`/api/projects/${NO_PROJECT}/bots`);
  show();
  fireEvent.click(await screen.findByTestId('sidebar-new-bot'));
  fireEvent.change(await screen.findByTestId('bot-name'), { target: { value: 'Robin' } });
  release();
  await waitFor(() => expect(screen.getByTestId(/^bot-face-studio/)).toBeInTheDocument());
  expect(screen.getByTestId('bot-name')).toHaveValue('Robin');
});

/** What the chat's header and search offer. */
function BotControls() {
  const bot = useDirectBot(useAuiState((s) => s.threadListItem?.remoteId));
  const open = useOpenBot();
  return (
    <>
      {bot && <BotMenu bot={bot} projectId="web" />}
      <button onClick={() => void open('web', { id: 'Finch' })}>Find Finch</button>
    </>
  );
}

const press = async (name: string) => fireEvent.click(await screen.findByRole('button', { name, current: false }));

/** Opens the chat behind the face and archives it from its header. Undo is offered from then on. */
async function archiveChat(face: string, chatOnScreen: string) {
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  if (onScreen() !== chatOnScreen) await press(face);
  await waitFor(() => expect(onScreen()).toBe(chatOnScreen));
  await user.click(await screen.findByTestId('chat-header-bot'));
  await user.click(await screen.findByRole('menuitem', { name: 'Archive' }));
  await waitFor(() => expect(onScreen()).not.toBe(chatOnScreen));
}

function withFinch() {
  local.botsIn = { web: [lead, bot('Finch', 'f')], [NO_PROJECT]: [] };
  local.chats.push(chat('f', 'Finch', 'web', 5), chat('other', 'Other work', 'web', 40));
  show(<BotControls />);
}

it.each([
  ['its face', 'Finch'],
  ['search', 'Find Finch'],
])('archives a bot’s chat from its header, with Undo, and starts a fresh one from %s', async (_from, opener) => {
  const said = vi.spyOn(mfToast, 'info');
  withFinch();
  await archiveChat('Finch', 'local/f');
  act(() => (said.mock.lastCall![1]!.action as { onClick: () => void }).onClick());
  await waitFor(() => expect(onScreen()).toBe('local/f'));
  await archiveChat('Finch', 'local/f');
  // Pressed while Undo is still offered.
  await press(opener);
  await waitFor(() => expect(onScreen()).toBe('local/talk-Finch'));
  await pass(6100);
  expect(onScreen()).toBe('local/talk-Finch');
  expect(local.changes.filter((change) => change.includes('archive'))).toEqual([
    expect.stringContaining('POST /api/chats/f/archive-idle'),
  ]);
});

it('stays on a session picked while the bot’s old chat is still being archived', async () => {
  withFinch();
  await archiveChat('Finch', 'local/f');
  const archived = local.hold('/api/chats/f/archive-idle');
  await press('Finch');
  await pass(100);
  fireEvent.click(screen.getByText('Other work'));
  await waitFor(() => expect(onScreen()).toBe('local/other'));
  archived();
  await pass(500);
  expect(local.chats.find(({ id }) => id === 'f')).toHaveProperty('status', 'archived');
  expect(onScreen()).toBe('local/other');
});

it('starts a fresh chat on another worker while Undo is still offered for the one there', async () => {
  studio.projects = [project('web-studio', 'Web')];
  studio.botsIn = { 'web-studio': [lead, bot('Wren', 's')], [NO_PROJECT]: [] };
  studio.chats = [chat('s', 'Wren', 'web-studio', 5), chat('there', 'Studio work', 'web-studio', 9)];
  show(<BotControls />);
  await archiveChat('Wren', 'studio/s');
  fireEvent.click(await screen.findByTestId('worker-session-local-own'));
  await waitFor(() => expect(onScreen()).toBe('local/own'));
  await press('Wren');
  await waitFor(() => expect(onScreen()).toBe('studio/talk-Wren'));
  await pass(6100);
  expect(onScreen()).toBe('studio/talk-Wren');
});

it('offers no Archive for a coordinator', async () => {
  local.botsIn = { web: [lead], [NO_PROJECT]: [] };
  show(<BotControls />);
  fireEvent.click(await screen.findByTestId('project-home-web'));
  fireEvent.keyDown(await screen.findByTestId('chat-header-bot'), { key: 'Enter' });
  expect(await screen.findByRole('menuitem', { name: 'Find in chat' })).toBeVisible();
  expect(screen.queryByRole('menuitem', { name: 'Archive' })).toBeNull();
});
