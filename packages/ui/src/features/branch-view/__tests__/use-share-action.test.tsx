import { createCloudApi } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MoveLink } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { useProjectsStore } from '@/store/projects';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { useWorkerSessions } from '../../sessions/runtime/worker-sessions';
import { useShareRequest } from '../navigation';
import { useShareAction } from '../use-share-action';

const fake = vi.hoisted(() => ({
  item: {} as Record<string, unknown>,
  cloud: true,
  moved: null as MoveLink | null,
  copies: new Map<string, string>(),
  status: vi.fn(),
  shares: [] as unknown[],
}));
vi.mock('@/lib/api/chat-share', () => ({ chatShare: { status: fake.status } }));
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAuiState: (select: (state: unknown) => unknown) => select({ threads: { threadItems: [fake.item] } }),
}));
const transport = async ({ path }: { path: string }) => ({
  status: 200,
  body: { data: path.endsWith('/members') ? [{ id: 'olivia', name: 'Olivia', membershipId: 'o' }] : fake.shares },
});
const account = {
  profile: { id: 'me' },
  api: createCloudApi(transport),
  transport,
  signal: new AbortController().signal,
};
vi.mock('../../cloud/workspace', () => {
  const project = { id: 'cloud-p', name: 'Northwind', membershipId: 'm' };
  return {
    useSharedWork: (id?: string) => ({
      account,
      snapshot: fake.cloud ? { projects: [project], issues: [] } : undefined,
      project: fake.cloud && id === 'p' ? project : undefined,
    }),
    hasLocalBinding: (id: string) => id === 'p',
    copyKey: (workerId: string, localId: string) => JSON.stringify([workerId, localId]),
    linkedCopies: () => fake.copies,
  };
});
vi.mock('../../session-moves/status', () => ({ useMoveStatus: () => fake.moved }));

beforeEach(() => {
  Object.assign(fake, { cloud: true, moved: null, copies: new Map(), shares: [] });
  fake.status.mockReset().mockResolvedValue({ state: 'none', checked: true });
  fake.item = { id: 'chat', remoteId: 'chat', status: 'regular', custom: { projectId: 'p' } };
});
afterEach(() => {
  useShareRequest.setState({ request: null });
  useWorkerSessions.setState({ workers: {} });
  useProjectsStore.setState({ projects: [] });
  setActiveDaemon(local);
});

const DaemonPort = ({ children }: { children: ReactNode }) => (
  <DaemonPortProvider port={0}>{children}</DaemonPortProvider>
);
const local = getActiveDaemon();
const NOT_SHARED = 'Only sessions in a shared project can be shared.';

it.each([
  ['a private project', { custom: { projectId: 'private' } }, 'Invite someone to Garden to share this.'],
  ['no project', { custom: { projectId: 'p', noProject: true } }, NOT_SHARED],
  ['a temporary session', { custom: { projectId: 'p', temporary: true } }, NOT_SHARED],
  ['an archived session', { status: 'archived' }, NOT_SHARED],
  ['a session that is not listed', { id: 'other', remoteId: 'other' }, NOT_SHARED],
])('says why it can’t share: %s', (_, change, reason) => {
  useProjectsStore.setState({ projects: [{ id: 'private', name: 'Garden' }] as never });
  Object.assign(fake.item, change);
  const { result } = renderHook(() => useShareAction('chat'), { wrapper: DaemonPort });
  expect(result.current.state).toEqual({ kind: 'unavailable', reason });
  result.current.run();
  expect(useShareRequest.getState().request).toBeNull();
});

it.each([
  ['Cloud is unreachable', { cloud: false }, 'Reconnect to Mainframe Cloud to share this session.'],
  ['it moved', { moved: {} as MoveLink }, 'This session moved. Share it from where it continues.'],
])('says why a session of a shared project can’t be shared when %s', (_, change, reason) => {
  Object.assign(fake, change);
  const { result } = renderHook(() => useShareAction('chat'), { wrapper: DaemonPort });
  expect(result.current.state).toEqual({ kind: 'unavailable', reason });
});

const live = (over: object = {}) => ({
  state: 'live',
  sourceId: 'branch',
  share: { shareId: 'share', revision: 1, audience: 'project' },
  checked: true,
  ...over,
});
/** Each test has its own chat: what a worker answered about one stays known while the app runs. */
let serial = 0;
function openChat(projectId = 'p') {
  const id = `chat-${serial++}`;
  fake.item = { id, remoteId: id, status: 'regular', custom: { projectId } };
  return renderHook(() => useShareAction(id), { wrapper: DaemonPort }).result;
}

it('names who can read a chat that was shared from another device', async () => {
  fake.shares = [{ id: 'share', sourceId: 'branch', ownerId: 'm', audience: 'selected', membershipIds: ['o'] }];
  fake.status.mockResolvedValue(live());
  const result = openChat();
  await waitFor(() => expect(result.current.label).toBe('Shared with Olivia'));
  expect(result.current.state).toEqual({ kind: 'shared' });
});

it('keeps the last answer while Cloud can’t be reached, and says that it may be old', async () => {
  fake.status.mockResolvedValue(live({ checked: false }));
  const result = openChat();
  await waitFor(() => expect(result.current.state.kind).toBe('shared'));
  expect(result.current).toMatchObject({
    label: 'Shared with the whole project',
    state: { note: 'Mainframe Cloud isn’t answering, so this may have changed.' },
  });
});

it('still says that a chat is shared while this device is offline', async () => {
  fake.cloud = false;
  fake.status.mockResolvedValue(live({ checked: false }));
  const result = openChat();
  await waitFor(() => expect(result.current.label).toBe('Shared with the whole project'));
  const reason = 'Reconnect to Mainframe Cloud to change who can read it.';
  expect(result.current.state).toEqual({ kind: 'unavailable', reason, shared: true });
});

it('offers Share again once a share has ended', async () => {
  fake.shares = [{ id: 'share', sourceId: 'branch', ownerId: 'm', audience: 'project' }];
  fake.status.mockResolvedValue({ state: 'stopped', sourceId: 'branch', checked: true });
  const result = openChat();
  await waitFor(() => expect(fake.status).toHaveBeenCalled());
  expect(result.current).toMatchObject({ label: 'Share…', state: { kind: 'ready' } });
});

it('says when the worker of the chat doesn’t answer', async () => {
  fake.status.mockRejectedValue(new Error('offline'));
  const result = openChat();
  await waitFor(() => expect(result.current.state.kind).toBe('unavailable'));
  expect(result.current.hasReaders).toBe(true);
  expect(result.current.state).toMatchObject({
    reason: 'Its worker isn’t answering. Share it once the worker is back.',
  });
});

it('shares a chat from another of this person’s workers in the project the sidebar lists it under', async () => {
  setActiveDaemon({ ...local, id: 'studio', kind: 'remote' });
  useProjectsStore.setState({ projects: [{ id: 'there', name: 'Northwind' }] as never });
  const linked = { items: [], bots: {}, online: true, projects: [{ id: 'p', name: 'Northwind' }] };
  useWorkerSessions.setState({ workers: { local: linked } as never });
  fake.copies = new Map([[JSON.stringify(['local', 'p']), 'cloud-p']]);
  const result = openChat('there');
  await waitFor(() => expect(result.current.state.kind).toBe('ready'));
  result.current.run();
  expect(useShareRequest.getState().request).toMatchObject({
    scope: { localId: 'there', project: 'cloud-p', projectName: 'Northwind', member: 'm' },
  });
});

it('offers no share action when the worker refuses a bot session', async () => {
  fake.status.mockResolvedValue({ state: 'blocked', checked: true });
  const result = openChat();
  await waitFor(() => expect(result.current.state.kind).toBe('unavailable'));
  expect(result.current.hasReaders).toBeFalsy();
  result.current.run();
  expect(useShareRequest.getState().request).toBeNull();
});
