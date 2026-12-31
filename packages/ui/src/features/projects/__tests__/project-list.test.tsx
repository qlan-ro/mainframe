// @vitest-environment jsdom
/** The sidebar's project list: folds, project tools, states, and what each row opens. */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { shortcutAction } from '@/features/shortcuts/action-store';
import { useIndexHintsStore } from '@/features/shortcuts/index-hints';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { buildLocalTarget } from '@/lib/daemon/local-target';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useUnreadStore } from '@/store/unread-store';

const openHome = vi.hoisted(() => vi.fn());
vi.mock('../bot-directory', () => ({
  useOpenBot: () => openHome,
  useOpenProjectPage: () => vi.fn(),
  useDirectoryEntries: () => new Map(),
}));

import { list, row } from '../../sessions/__tests__/session-rows-fixture';
import type { SessionCustom } from '../../sessions/view-model/chat-to-thread-custom';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { type LinkedTreeRow } from '../project-tree';
import { listed, measureRows, sendFirst, show, showBots } from './project-list-harness';

const prefs = useSidebarPrefs.getState;
const WEB: Partial<SessionCustom> = { projectId: 'web' };
const API: Partial<SessionCustom> = { projectId: 'api' };
const LOOSE: Partial<SessionCustom> = { projectId: 'scratch', noProject: true };
const open = { web: false, api: false };

afterEach(() => {
  setActiveDaemon(buildLocalTarget(0));
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  vi.clearAllMocks();
  useSidebarPrefs.setState({ folded: {}, pinnedProjects: [], hiddenProjects: [], activityInFolded: true });
  useUnreadStore.setState({ unread: new Set() });
});

it('opens a project from its name, folds only from its chevron, and keeps the fold for the next launch', async () => {
  await show({ chats: { alpha: WEB, beta: { ...WEB, pinned: true } } });
  expect(listed()).toEqual(['beta']);
  fireEvent.click(screen.getByTestId('project-home-web'));
  expect(openHome).toHaveBeenCalledExactlyOnceWith('web');
  expect(listed()).toEqual(['beta']);

  const chevron = screen.getByRole('button', { name: 'Expand Web' });
  expect(chevron).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(chevron);
  await waitFor(() => expect(listed()).toEqual(['beta', 'alpha']));
  const stored = localStorage.getItem(useSidebarPrefs.persist.getOptions().name!);
  expect(JSON.parse(stored!).state.folded).toEqual({ web: false });
});

it('keeps the keyboard on the chevron that opens the first project of a list with everything folded', async () => {
  measureRows();
  await show({ chats: { alpha: WEB, beta: API }, measured: true });
  expect(listed()).toEqual([]);
  const chevron = screen.getByTestId('project-fold-web');
  chevron.focus();
  fireEvent.click(chevron);
  await waitFor(() => expect(listed()).toEqual(['alpha']));
  expect(chevron).toHaveFocus();
});

it('keeps the keyboard on a project’s control when the project moves to the top', async () => {
  measureRows();
  await show({ chats: { alpha: WEB, beta: API }, measured: true });
  const first = () => screen.getAllByTestId(/^project-home-/)[0]!.dataset.testid;
  screen.getByTestId('project-fold-api').focus();
  act(() => prefs().setProjectPinned('api', true));
  await waitFor(() => expect(first()).toBe('project-home-api'));
  expect(screen.getByTestId('project-fold-api')).toHaveFocus();

  screen.getByTestId('project-fold-api').blur();
  await act(() => new Promise((done) => setTimeout(done)));
  act(() => prefs().setProjectPinned('api', false));
  await waitFor(() => expect(first()).toBe('project-home-web'));
  expect(document.body).toHaveFocus();
});

it('goes Home from "No project" without folding or unfolding it', async () => {
  useSidebarPrefs.setState({ folded: { [NO_PROJECT]: true } });
  await show({ chats: { alpha: LOOSE } });
  fireEvent.click(screen.getByRole('button', { name: 'No project. Open Home' }));
  expect(openHome).toHaveBeenCalledExactlyOnceWith(NO_PROJECT);
  expect(prefs().folded).toEqual({ [NO_PROJECT]: true });
  expect(screen.queryByTestId(`project-bots-${NO_PROJECT}`)).toBeNull();
  expect(screen.getAllByTestId('role-label')).toHaveLength(2);
});

it('keeps drafts out of the list and a project folded after its first message, with the open session shown', async () => {
  const chats = { alpha: { ...WEB, pinned: true }, beta: WEB };
  const { update } = await show({ chats });
  expect(screen.queryByTestId('sessions-draft-row')).toBeNull();
  expect(listed()).toEqual(['alpha']);

  let sent = '';
  await act(async () => void (sent = (await sendFirst()).remoteId));
  await update({ chats: { [sent]: { ...WEB, displayStatus: 'working' }, ...chats } });
  expect(screen.queryByTestId('sessions-draft-row')).toBeNull();
  expect(prefs().folded).toEqual({});
  expect(listed()).toEqual(['alpha', sent]);
});

it('shows only the name of a project without sessions, until its first one', async () => {
  const { update } = await show({ chats: { alpha: WEB } });
  expect(screen.queryByTestId('project-fold-api')).toBeNull();
  expect(screen.getByRole('button', { name: 'Api bots' })).toBeInTheDocument();
  await update({ chats: { alpha: WEB, beta: API } });
  expect(screen.getByRole('button', { name: 'Expand Api' })).toBeInTheDocument();
});

it('offers bots, a new session and pinning on a folded project as on an open one', async () => {
  useSidebarPrefs.setState({ folded: { api: false } });
  await show({ chats: { alpha: API } });
  for (const id of ['web', 'api'])
    for (const tool of ['bots', 'session', 'more'])
      expect(screen.getByTestId(`project-${tool}-${id}`)).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('project-bots-web'));
  expect(showBots).toHaveBeenCalledExactlyOnceWith('web', screen.getByTestId('project-bots-web'));

  fireEvent.click(screen.getByTestId('project-more-api'));
  fireEvent.click(await screen.findByTestId('project-pin-api'));
  const names = () => screen.getAllByTestId(/^project-home-/).map((el) => el.dataset.testid);
  await waitFor(() => expect(names()).toEqual(['project-home-api', 'project-home-web']));
  expect(screen.getByRole('button', { name: 'Api, Coordinator, pinned' })).toBeInTheDocument();
});

it('says what waits in a folded project that lists nothing, and opens it', async () => {
  useSidebarPrefs.setState({ activityInFolded: false });
  await show({ chats: { alpha: { ...WEB, hasPending: true }, beta: { ...API, displayStatus: 'working' } } });
  expect(listed()).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'Needs you in Web. Open alpha' }));
  await waitFor(() => expect(list.mainId).toBe('alpha'));
});

it('keeps waiting visible on this Mac while it reconnects', async () => {
  useSidebarPrefs.setState({ folded: open });
  await show({ offline: true, chats: { alpha: { ...WEB, hasPending: true } } });
  expect(within(row('alpha')!).getByTestId('sessions-row-status')).toHaveAttribute('data-status', 'needs-you');
});

it('shows an unreachable worker’s chats as offline, without counting them as waiting', async () => {
  setActiveDaemon({ id: 'remote', kind: 'remote', label: 'Worker', baseUrl: 'https://worker.invalid', token: null });
  useSidebarPrefs.setState({ folded: { web: false }, activityInFolded: false });
  await show({ offline: true, chats: { alpha: { ...WEB, hasPending: true }, beta: { ...API, hasPending: true } } });
  expect(within(row('alpha')!).getByTestId('sessions-row-status')).toHaveAttribute('data-status', 'offline');
  expect(screen.queryByTestId('project-status-api')).toBeNull();
});

it('shows a teammate’s chat with its own title and their name, opened by its own source', async () => {
  useSidebarPrefs.setState({ folded: open });
  const olivia: LinkedTreeRow = {
    kind: 'linked',
    key: 'shared:1',
    title: 'Launch buttons',
    state: 'idle',
    offline: false,
    updatedAt: Date.now(),
    person: 'Olivia',
    open: vi.fn(),
  };
  await show({ chats: { alpha: WEB }, linked: [olivia] });
  const button = await screen.findByRole('button', { name: 'Launch buttons, Olivia' });
  expect(button).toHaveTextContent(/^Launch buttonsOlivia$/);
  fireEvent.click(button);
  expect(olivia.open).toHaveBeenCalledOnce();
});

it.each<[LinkedTreeRow['state'], boolean, string]>([
  ['running', false, 'Designer, running'],
  ['needs-you', false, 'Designer, needs you'],
  ['running', true, 'Designer, offline'],
  ['idle', false, 'Designer'],
])('says what a shared bot’s chat is doing: %s, offline %s', async (state, offline, name) => {
  useSidebarPrefs.setState({ folded: open });
  const row = { kind: 'linked', key: 'shared:1', title: 'Designer', updatedAt: Date.now(), open: vi.fn() } as const;
  await show({ chats: { alpha: WEB }, linked: [{ ...row, state, offline }] });
  expect(await screen.findByRole('button', { name })).toBeVisible();
});

it('numbers the chats from top to bottom across projects for ⌘1 to ⌘9', async () => {
  useSidebarPrefs.setState({ folded: open });
  await show({ chats: { alpha: API, beta: WEB, gamma: WEB, delta: LOOSE } });
  expect(listed()).toEqual(['beta', 'gamma', 'alpha', 'delta']);
  act(() => useIndexHintsStore.setState({ revealed: true }));
  const hint = (id: string) => within(row(id)!).getByTestId('sessions-row-hint').textContent;
  expect(['beta', 'gamma', 'alpha', 'delta'].map(hint)).toEqual(['1', '2', '3', '4']);
  act(() => useIndexHintsStore.setState({ revealed: false }));

  act(() => void shortcutAction('sessions.tab-by-index')!(2));
  await waitFor(() => expect(list.mainId).toBe('alpha'));
});

it('lists every match of a session filter, whatever is folded, and leaves out projects without one', async () => {
  await show({ filtered: true, chats: { alpha: WEB, beta: WEB } });
  expect(listed()).toEqual(['alpha', 'beta']);
  expect(screen.queryByTestId('project-home-api')).toBeNull();
  expect(screen.queryByTestId('project-fold-web')).toBeNull();
});

it('leaves room for the parked project name above the list’s fade', async () => {
  const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const height =
      this.dataset.testid === 'sidebar-scroll' ? 900 : this.dataset.slot === 'sidebar-group-label' ? 34 : 0;
    return new DOMRect(0, 0, 300, height);
  });
  await show({ chats: { alpha: WEB } });
  fireEvent.scroll(screen.getByTestId('sidebar-scroll'));
  await waitFor(() =>
    expect(screen.getByTestId('sidebar-scroll').style.getPropertyValue('--scroll-fade-inset-t')).toBe('34px'),
  );
  rect.mockRestore();
});

it('keeps the list as tall as its rows, so a parked project name never leaves the top', async () => {
  await show({ chats: { alpha: WEB } });
  expect(document.querySelector('[data-virtuoso-scroller]')).toHaveClass('shrink-0');
});
