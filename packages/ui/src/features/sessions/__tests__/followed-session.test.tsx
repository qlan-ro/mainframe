/** A teammate's session, a shared bot and shared projects in the sidebar, and who has the main column. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resetHostForTesting } from '@/lib/host';
import { reloadProjects } from '@/store/projects';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useUiPrefs } from '@/store/ui-prefs';
import { fakeCloud } from '../../branch-view/__tests__/fake-cloud';
import { useCloudAccount, type Account } from '../../cloud/account';
import { refreshCloud } from '../../cloud/workspace';
import { useRecentChats } from '../../recent-chats/recent-chats';
import { closeSharedBot, openSharedSession } from '../../shared-bots';
import { MEMBERS, makeShare } from '../../shared-sessions/__tests__/fixtures';
import { endTurn } from '../navigation-turn';
import { leaveColumnGuest } from '../new-thread/column-guest';
import { resetWorkerRetries } from '../runtime/worker-feed';
import { useWorkerSessions } from '../runtime/worker-sessions';
import { chat, installWorkers, project, show, workers } from './workers-fixture';

const NORTHWIND = { id: 'proj-northwind', name: 'Northwind', membershipId: 'mem-olivia', role: 'member' };
const ATLAS = { id: 'proj-atlas', name: 'Atlas', membershipId: 'mem-olivia-2', role: 'member' };

const link = (workerId: string, localId: string, membershipId = NORTHWIND.membershipId) =>
  localStorage.setItem(
    `mf:project-link:${JSON.stringify([workerId, 'acc-olivia', NORTHWIND.id, membershipId])}`,
    localId,
  );

async function signIn() {
  const { transport } = fakeCloud([makeShare({ title: 'Pricing copy' })]);
  const account = {
    profile: { id: 'acc-olivia', name: 'Olivia', email: 'olivia@example.test' },
    api: {
      workspace: async () => ({ projects: [NORTHWIND, ATLAS], projectRevisions: {}, invitations: [] }),
      members: async () => MEMBERS,
    },
    signal: new AbortController().signal,
    transport,
  };
  useCloudAccount.setState({ account: account as unknown as Account });
  await refreshCloud();
}

beforeEach(async () => {
  localStorage.clear();
  endTurn();
  resetWorkerRetries();
  useWorkerSessions.setState({ workers: {} });
  useRecentChats.setState({ chats: [] });
  useUiPrefs.setState({ sidebarView: 'chats' });
  const folded = { 'p-local': false, 'p-studio': false };
  useSidebarPrefs.setState({ folded, pinnedProjects: [], hiddenProjects: [], families: {} });
  await installWorkers();
  workers.local.projects = [project('p-local', 'Garden')];
  workers.local.chats = [chat('own', 'Own work', 'p-local', 5), chat('own2', 'Own notes', 'p-local', 9)];
  workers.studio.projects = [project('p-studio', 'Northwind')];
  workers.studio.chats = [chat('c1', 'Studio work', 'p-studio', 10)];
  await signIn();
});
afterEach(() => {
  cleanup();
  leaveColumnGuest();
  useCloudAccount.setState({ account: null });
  resetHostForTesting();
  vi.unstubAllGlobals();
});

const onScreen = () => screen.getByTestId('on-screen').textContent;
const selected = () =>
  [...document.querySelectorAll('[data-slot="sidebar-menu"] [data-active="true"]')].map((row) => row.textContent);
const shared = async () => (await screen.findByText('Pricing copy')).closest('button')!;

async function follow() {
  link('local', 'p-local');
  show();
  await waitFor(() => expect(onScreen()).toBe('local/own'));
  fireEvent.click(await shared());
  await waitFor(() => expect(onScreen()).toBe('share:share-1'));
}

it('lists what a teammate shares under its project with their name, and selects it while it is followed', async () => {
  await follow();
  expect(await shared()).toHaveTextContent('James');
  expect(selected()).toEqual([expect.stringContaining('Pricing copy')]);
});

it.each<[string, () => void, string]>([
  ['the session behind it', () => fireEvent.click(screen.getByText('Own work')), 'local/own'],
  ['another session', () => fireEvent.click(screen.getByText('Own notes')), 'local/own2'],
  ['Tasks', () => fireEvent.click(screen.getByTestId('sidebar-action-tasks')), 'local/own'],
  ['New session', () => fireEvent.click(screen.getByTestId('sidebar-action-new-thread')), 'local/draft'],
  ['Home', () => fireEvent.click(screen.getByTestId('sidebar-action-home')), 'local/own'],
  [
    '⌃⇥, which leads to the session behind it',
    () => fireEvent.keyDown(window, { code: 'Tab', key: 'Tab', ctrlKey: true }),
    'local/own',
  ],
])('stops following for %s', async (_pick, pick, then) => {
  await follow();
  pick();
  await waitFor(() => expect(onScreen()).toBe(then));
});

it('gives the column to whichever of a teammate’s session and a shared bot was opened last', async () => {
  await follow();
  act(() => openSharedSession('p-local', 'designer', 's1'));
  expect(onScreen()).toBe('shared:designer:s1');
  fireEvent.click(await shared());
  await waitFor(() => expect(onScreen()).toBe('share:share-1'));
  act(() => closeSharedBot());
  expect(onScreen()).toBe('share:share-1');
});

it('closes a shared bot for the session that is already open behind it', async () => {
  show();
  await waitFor(() => expect(onScreen()).toBe('local/own'));
  act(() => openSharedSession('p-local', 'designer', 's1'));
  expect(selected()).toEqual([]);
  fireEvent.click(await screen.findByText('Own work'));
  await waitFor(() => expect(onScreen()).toBe('local/own'));
});

it('goes to the worker that has the project before it follows, and stays there', async () => {
  link('studio', 'p-studio');
  show();
  fireEvent.click(await shared());
  await waitFor(() => expect(onScreen()).toBe('share:share-1'));
  await screen.findByTestId('worker-session-local-own');
  expect(onScreen()).toBe('share:share-1');
  // Behind it is that worker's own session, whatever its list held when it arrived.
  fireEvent.click(await screen.findByText('Studio work'));
  await waitFor(() => expect(onScreen()).toBe('studio/c1'));
});

it('offers a Cloud project no worker has, and not one that is linked', async () => {
  link('studio', 'p-studio');
  show();
  expect(await screen.findByTestId('shared-project-proj-atlas')).toHaveTextContent('Not set up here');
  await waitFor(() => expect(screen.queryByTestId('shared-project-proj-northwind')).toBeNull());
  expect(within(await screen.findByTestId('project-home-p-studio')).getByText('Northwind')).toBeInTheDocument();
});

it('marks only the new copy as shared after someone left a project and joined it again', async () => {
  workers.local.projects = [project('p-local', 'Northwind before'), project('p-again', 'Northwind')];
  link('local', 'p-local', 'mem-before-leaving');
  link('local', 'p-again');
  show();
  await act(() => reloadProjects(Number(new URL(workers.local.baseUrl).port)));
  const again = await screen.findByTestId('project-home-p-again');
  expect(within(again).getByLabelText('Shared project')).toBeInTheDocument();
  expect(within(screen.getByTestId('project-home-p-local')).queryByLabelText('Shared project')).toBeNull();
});
