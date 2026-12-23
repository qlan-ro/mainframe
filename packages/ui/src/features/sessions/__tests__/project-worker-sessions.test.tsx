/** Sessions this person started on a project worker: they stay listed after leaving it, and open again. */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CloudProject, CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudWorker } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { resetHostForTesting } from '@/lib/host';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useCloudAccount, type Account } from '../../cloud/account';
import { clearKnownCloud, rememberProjects } from '../../cloud/known';
import { reloadKnownWorkspaces, rememberWorkspace } from '../../project-workers/known-workspaces';
import { connectWorkspace } from '../../project-workers/workspace-access';
import { useRecentChats } from '../../recent-chats/recent-chats';
import { endTurn } from '../navigation-turn';
import { resetWorkerRetries } from '../runtime/worker-feed';
import { useWorkerSessions } from '../runtime/worker-sessions';
import { chat, installWorkers, project, show, shown, workers } from './workers-fixture';

const { local, team } = workers;
const TEAM = 'workspace:team';
const northwind = { id: 'cloud-1', name: 'Northwind', membershipId: 'member-1', role: 'member' } as CloudProject;
const server: CloudWorker = {
  id: 'w1',
  projectId: 'cloud-1',
  name: 'Team server',
  publicId: 'team-server',
  projectWide: false,
  retiredAt: null,
  workspaceId: 'team',
  revision: 1,
};
let granted = true;

const transport: CloudTransport = async ({ path }) => {
  if (!granted) return { status: 404, body: { error: 'No access', code: 'worker_not_found' } };
  if (!path.endsWith('/access')) return { status: 200, body: { data: path.endsWith('/release') ? null : server } };
  const expiresAt = new Date(Date.now() + 300_000).toISOString();
  return { status: 200, body: { data: { ticket: 'team-pass-7', workspaceId: 'team', expiresAt } } };
};
const account = {
  profile: { id: 'person-1', name: 'Sam' },
  api: { project: async () => northwind },
  signal: new AbortController().signal,
  transport,
} as unknown as Account;

beforeEach(async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubEnv('VITE_MAINFRAME_WORKER_DOMAIN', 'workers.example');
  localStorage.clear();
  reloadKnownWorkspaces();
  endTurn();
  resetWorkerRetries();
  useWorkerSessions.setState({ workers: {} });
  useRecentChats.setState({ chats: [] });
  useSidebarPrefs.setState({ folded: { 'p-local': false }, pinnedProjects: [], hiddenProjects: [], families: {} });
  await installWorkers();
  granted = true;
  local.projects = [project('p-local', 'Northwind')];
  local.chats = [chat('own', 'Own work', 'p-local', 20)];
  team.projects = [project('p-team', 'Northwind')];
  team.chats = [chat('t1', 'Is the total right?', 'p-team', 5)];
  useCloudAccount.setState({ account });
  rememberProjects(account.profile, [northwind]);
});
afterEach(async () => {
  if (getActiveDaemon().id === TEAM) await act(() => shown.switchTo({ ...getActiveDaemon(), id: 'elsewhere' }));
  cleanup();
  vi.runOnlyPendingTimers();
  useCloudAccount.setState({ account: null });
  clearKnownCloud();
  resetHostForTesting();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const onScreen = () => screen.getByTestId('on-screen').textContent;
const teamRow = () => screen.findByTestId(`worker-session-${TEAM}-t1`);

/** Opens the team's server, as "Run on" does, then goes back to a session on this Mac. */
async function visitAndLeave() {
  show();
  await waitFor(() => expect(onScreen()).toBe('local/own'));
  await act(() => connectWorkspace(server, account, shown.switchTo));
  await waitFor(() => expect(onScreen()).toBe(`${TEAM}/t1`));
  fireEvent.click(await screen.findByTestId('worker-session-local-own'));
  await waitFor(() => expect(onScreen()).toBe('local/own'));
}

it('keeps a project worker’s session under its project after leaving it, and opens it again', async () => {
  await visitAndLeave();
  const row = await teamRow();
  expect(screen.getAllByTestId(/^project-home-/)).toHaveLength(1);
  await waitFor(() => expect(within(row).getByTestId('sessions-row-status').dataset.status).not.toBe('offline'));

  act(() => team.update({ id: 't1', displayStatus: 'waiting' }));
  await waitFor(() => expect(within(row).getByTestId('sessions-row-status').dataset.status).toBe('needs-you'));

  fireEvent.click(await teamRow());
  await waitFor(() => expect(onScreen()).toBe(`${TEAM}/t1`));
});

it('reads the worker as soon as Cloud is signed in, not at its next retry', async () => {
  rememberWorkspace({ id: server.id, projectId: server.projectId, workspaceId: 'team', name: server.name });
  useCloudAccount.setState({ account: null });
  show();
  await waitFor(() => expect(onScreen()).toBe('local/own'));
  await act(() => vi.advanceTimersByTimeAsync(1000));
  act(() => useCloudAccount.setState({ account }));
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(within(await teamRow()).getByTestId('sessions-row-status').dataset.status).toBe('idle');
});

it('drops the sessions once this person can no longer use the worker', async () => {
  await visitAndLeave();
  await teamRow();
  granted = false;
  await act(() => vi.advanceTimersByTimeAsync(400_000));
  await waitFor(() => expect(screen.queryByTestId(`worker-session-${TEAM}-t1`)).toBeNull());
});

it('keeps no ticket on this device, and nothing at all after signing out', async () => {
  await visitAndLeave();
  await teamRow();
  await act(() => vi.advanceTimersByTimeAsync(3000));
  expect(JSON.stringify(localStorage)).not.toContain('team-pass-7');
  act(() => clearKnownCloud());
  await waitFor(() => expect(screen.queryByTestId(`worker-session-${TEAM}-t1`)).toBeNull());
});
