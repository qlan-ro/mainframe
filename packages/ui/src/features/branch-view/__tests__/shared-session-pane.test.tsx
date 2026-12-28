import { createCloudApi } from '@qlan-ro/mainframe-client-core/api/cloud';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { setSessionNavigator } from '@/lib/session-nav';
import { GuestHeaderSlot } from '../../chat/thread/GuestHeader';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { makeFrame, makeShare } from '../../shared-sessions/__tests__/fixtures';
import { followShare, stopFollowing, useFollowedShare } from '../navigation';
import { SharedSessionPane } from '../SharedSessionPane';
import { CODE, fakeDaemon, RELAY_PORT } from './fake-daemon';

const world = vi.hoisted(() => ({
  account: null as unknown,
  member: true,
  threads: [] as unknown[],
}));
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAuiState: (select: (state: unknown) => unknown) => select({ threads: { threadItems: world.threads } }),
}));
vi.mock('../../sessions/use-projects', () => ({ useProjects: () => ({ projects: [] }) }));
vi.mock('../../cloud/workspace', () => {
  const project = { id: 'proj-northwind', name: 'Northwind', membershipId: 'mem-olivia' };
  const seat = () => (world.member ? project : undefined);
  return {
    projectAccess: () => (seat() ? { account: world.account, project } : null),
    useSharedWork: () => ({ account: world.account, project: seat() }),
  };
});
function Column() {
  const followed = useFollowedShare((s) => s.followed);
  return followed && <SharedSessionPane {...followed} />;
}

function App() {
  return (
    <DaemonPortProvider port={0}>
      <TooltipProvider>
        <GuestHeaderSlot />
        <Column />
      </TooltipProvider>
    </DaemonPortProvider>
  );
}

let daemon: ReturnType<typeof fakeDaemon>;

async function connect() {
  await waitFor(() => expect(daemon.connected()).toBe(true));
  daemon.send(makeFrame());
  await screen.findByTestId('shared-transcript');
}

const open = vi.fn();

beforeEach(() => {
  localStorage.clear();
  Object.assign(world, { member: true, threads: [] });
  daemon = fakeDaemon();
  setHostForTesting(new FakeHostBridge({ daemon: { port: RELAY_PORT } }));
  world.account = {
    profile: { id: 'acc-olivia' },
    signal: new AbortController().signal,
    api: createCloudApi(daemon.transport),
    transport: daemon.transport,
  };
  vi.stubGlobal(
    'fetch',
    async (url: string, init?: RequestInit) =>
      daemon.fetch(url, init) ?? Response.json({ success: true, data: { id: 'my-fork', projectId: 'local-p' } }),
  );
  setSessionNavigator(open);
});
afterEach(() => {
  act(() => stopFollowing());
  setSessionNavigator(null);
  resetHostForTesting();
  open.mockClear();
  vi.unstubAllGlobals();
});

it('opens a new fork straight away, and offers it again the next time', async () => {
  const user = userEvent.setup();
  followShare({ localId: 'local-p', share: makeShare() });
  const { rerender } = render(<App />);
  await connect();
  expect(await screen.findByText(/Shared by James/)).toBeVisible();
  expect(screen.queryByTestId('shared-session-forked')).toBeNull();
  await user.click(screen.getByTestId('shared-session-fork'));
  await waitFor(() => expect(open).toHaveBeenCalledWith('my-fork', undefined));
  expect(screen.queryByTestId('shared-session')).toBeNull();

  world.threads = [{ id: 'my-fork', remoteId: 'my-fork', status: 'regular', title: 'Launch copy', custom: {} }];
  act(() => followShare({ localId: 'local-p', share: makeShare() }));
  rerender(<App />);
  await user.click(screen.getByTestId('shared-session-open-fork'));
  expect(open).toHaveBeenCalledTimes(2);
});

it('stays to say that access was removed when the project disappears', async () => {
  followShare({ localId: 'local-p', share: makeShare() });
  const { rerender } = render(<App />);
  await connect();
  world.member = false;
  rerender(<App />);
  act(() => daemon.drop());
  expect(await screen.findByTestId('shared-session-removed')).toBeVisible();
  expect(screen.queryByText('Launch copy')).toBeNull();
});

it('opens a session from an unknown device only after the viewer compares the code and trusts it', async () => {
  const user = userEvent.setup();
  daemon.refuse('unverified');
  followShare({ localId: 'local-p', share: makeShare() });
  render(<App />);
  await user.click(await screen.findByTestId('shared-session-check-device'));
  expect(screen.getByRole('alertdialog', { name: 'Trust James’s device?' })).toBeVisible();
  expect(screen.getAllByRole('listitem').map((group) => group.textContent)).toEqual(CODE.split(' '));
  await user.click(screen.getByTestId('device-trust-cancel'));
  expect(daemon.trusted).toEqual([]);
  expect(daemon.opened).toEqual([]);

  await user.click(screen.getByTestId('shared-session-check-device'));
  await user.click(screen.getByTestId('device-trust-confirm'));
  await connect();
  expect(daemon.trusted).toEqual([daemon.grant.binding.owner]);
  expect(daemon.opened).toEqual([daemon.grant]);
  expect(screen.queryByRole('alertdialog')).toBeNull();
});

it('shows the code to read out while the owner has not trusted this device', async () => {
  daemon.refuse('waiting-for-owner');
  followShare({ localId: 'local-p', share: makeShare() });
  render(<App />);
  const notice = await screen.findByTestId('shared-session-waiting-for-owner');
  expect(notice).toHaveTextContent('Waiting for James to trust your device');
  expect(screen.getByTestId('device-code')).toBeVisible();
  expect(screen.queryByTestId('shared-session-check-device')).toBeNull();
});
