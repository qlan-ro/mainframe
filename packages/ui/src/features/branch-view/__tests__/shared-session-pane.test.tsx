import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { setSessionNavigator } from '@/lib/session-nav';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { makeDetail, makeFrame, makeShare, MEMBERS } from '../../shared-sessions/__tests__/fixtures';
import type { Frame } from '../frames';
import { followShare, stopFollowing, useFollowedShare } from '../navigation';
import { SharedSessionPane } from '../SharedSessionPane';

const world = vi.hoisted(() => ({
  account: null as unknown,
  member: true,
  threads: [] as unknown[],
  link: undefined as undefined | { send: (frame: Frame) => void; drop: () => void },
}));
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAuiState: (select: (state: unknown) => unknown) => select({ threads: { threadItems: world.threads } }),
}));
vi.mock('../../cloud/workspace', () => {
  const project = { id: 'proj-northwind', name: 'Northwind', membershipId: 'mem-olivia' };
  const seat = () => (world.member ? project : undefined);
  return {
    projectAccess: () => (seat() ? { account: world.account, project } : null),
    useSharedWork: () => ({ account: world.account, project: seat() }),
  };
});
vi.mock('../connection', () => ({
  follow: (_api: unknown, _viewer: string, send: (frame: Frame) => void, drop: () => void) => {
    world.link = { send, drop };
    return () => undefined;
  },
}));

function Column() {
  const followed = useFollowedShare((s) => s.followed);
  return followed && <SharedSessionPane {...followed} />;
}

function App() {
  return (
    <DaemonPortProvider port={0}>
      <TooltipProvider>
        <Column />
      </TooltipProvider>
    </DaemonPortProvider>
  );
}

async function connect() {
  await waitFor(() => expect(world.link).toBeDefined());
  act(() => world.link!.send(makeFrame()));
}

const open = vi.fn();

beforeEach(() => {
  localStorage.clear();
  Object.assign(world, { member: true, threads: [], link: undefined });
  world.account = {
    profile: { id: 'acc-olivia' },
    signal: new AbortController().signal,
    transport: async ({ path }: { path: string }) => {
      const data = path.endsWith('/members') ? MEMBERS : path.endsWith('/shares') ? [makeShare()] : makeDetail();
      return { status: 200, body: { data } };
    },
  };
  vi.stubGlobal('fetch', async () => Response.json({ success: true, data: { id: 'my-fork', projectId: 'local-p' } }));
  setSessionNavigator(open);
});
afterEach(() => {
  act(() => stopFollowing());
  setSessionNavigator(null);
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
  await waitFor(() => expect(open).toHaveBeenCalledWith('my-fork'));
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
  act(() => world.link!.drop());
  expect(await screen.findByTestId('shared-session-removed')).toBeVisible();
  expect(screen.queryByText('Launch copy')).toBeNull();
});
