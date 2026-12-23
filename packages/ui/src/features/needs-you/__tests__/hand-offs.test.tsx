/** Hand-offs between people in the list of what waits for this person. Only the network is fake. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { useWorkerSessions } from '../../sessions/runtime/worker-sessions';
import { fakeCloud } from '../../session-moves/__tests__/fake-cloud';
import {
  devicePeer,
  grantOf,
  offerOf,
  reviewOf,
  untrusted,
  type Routes,
} from '../../session-moves/__tests__/hand-off-fixtures';
import { show, signIn } from '../../session-moves/__tests__/hand-off-harness';
import { heldChat, recipientWorker, senderWorker } from '../../session-moves/__tests__/person-worker';

const fake = vi.hoisted(() => ({ opened: vi.fn(), change: vi.fn(), thread: vi.fn(), paired: [] as unknown[] }));
vi.mock('@/lib/session-nav', () => ({ openSessionOn: fake.opened }));
vi.mock('@/lib/toast', () => ({ mfToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('../../daemon/active-daemon-context', () => ({ useDaemonSwitch: () => fake.change }));
vi.mock('../../project-workers/use-workspaces', () => ({ useGranted: () => undefined }));
vi.mock('../../daemon/use-daemon-registry', () => ({
  useRemoteDaemons: () => fake.paired,
  peekRemoteDaemons: () => fake.paired,
  remoteDaemonsLoaded: () => true,
  daemonTarget: async (id: string) => ({ id, kind: 'remote', label: id, baseUrl: `http://${id}`, token: 't' }),
}));
vi.mock('../../chat/runtime/chat-extras', () => ({
  useChatExtras: () => ({ state: { chatConfig: { id: 'c1', projectId: 'p1' } } }),
}));
vi.mock('../../chat/thread/DesktopThreadComposer', () => ({ DesktopThreadComposer: () => null }));
vi.mock('../../chat/composer/strips/BottomStrip', () => ({ BottomStrip: () => null }));
vi.mock('../../sessions/runtime/use-thread-items', () => ({ useThreadItems: () => [] }));
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAui: () => ({ threads: { switchToThread: fake.thread } }),
}));

// MoveHost loads these on demand, which can outlast a query's one-second wait on a busy machine.
await Promise.all(
  ['MoveDialog', 'CheckDialog', 'TakeOverDialog'].map((name) => import(`../../session-moves/${name}.tsx`)),
);
const { MoveHost } = await import('../../session-moves/MoveHost');
const { MoveAwareComposer } = await import('../../session-moves/MoveAwareComposer');
const { NeedsYouSection } = await import('../NeedsYouSection');
const { useNeedsYou } = await import('../use-needs-you');

const TITLE = 'Fix the checkout total';
const inbound = (over: Partial<CloudHandoffOffer> = {}) =>
  offerOf({ ownerId: 'm-olivia', recipientId: 'm-ana', ...over });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const row = (kind: string) => screen.findByTestId(`needs-you-${kind}-o1`);
const nothing = () => waitFor(() => expect(screen.getByText('Nothing needs you right now.')).toBeVisible());
const Needs = () => <NeedsYouSection items={useNeedsYou()} acrossProjects />;

beforeEach(() => {
  fake.paired = [];
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  useWorkerSessions.setState({ workers: {} });
});

/** The app as it starts, with what Cloud and the workers hold. */
async function start(cloud: ReturnType<typeof fakeCloud>, routes: Routes, chat?: ReactNode) {
  await signIn(cloud, routes);
  show(
    <DaemonPortProvider port={31999}>
      <MoveHost />
      <Needs />
      {chat}
    </DaemonPortProvider>,
  );
  return (...names: string[]) => cloud.log.filter((step) => names.includes(step));
}

it('opens an offered chat where the person can decline it, and doesn’t list what they sent', async () => {
  const cloud = fakeCloud([inbound(), offerOf({ id: 'sent' })]);
  await start(cloud, {});
  expect(await row('offer')).toHaveTextContent(`${TITLE}Olivia handed you this chatNorth`);
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  press(TITLE);
  expect(await screen.findByRole('dialog')).toHaveTextContent('Olivia handed you this chat');
  press('Decline');
  await nothing();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(cloud.state.offers.find(({ id }) => id === 'o1')!.status).toBe('declined');
});

it('resumes an unfinished take-over at the review, on the worker that has the files', async () => {
  const mine = recipientWorker({ incoming: [heldChat()] });
  const steps = await start(fakeCloud([inbound({ status: 'accepted', decidedAt: 'then' })]), mine.routes);
  expect(await row('offer')).toHaveTextContent('Finish taking over from Olivia');
  await waitFor(() => expect(localStorage.getItem('mf:take-overs')).toContain('o1'));
  press(TITLE);
  expect(await screen.findByTestId('take-over-review')).toBeVisible();
  expect(steps('cloud accept', 'cloud POST relay', 'worker receive')).toEqual([]);
});

it.each([
  ['Cloud says it was completed', [inbound({ status: 'completed' })], heldChat()],
  ['only the worker knows it was completed', [], heldChat({ completed: true })],
])('offers an unopened chat again when %s, and only activates it', async (_, offers, held) => {
  const cloud = fakeCloud(offers);
  await start(cloud, recipientWorker({ incoming: [held] }).routes);
  expect(await row('taken')).toHaveTextContent('Yours now, not opened yet');
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  press(TITLE);
  await waitFor(() => expect(fake.opened).toHaveBeenCalledWith('local', 'dest-chat'));
  expect(cloud.log).toEqual(['worker activate']);
  await nothing();
});

it('lists a chat once while Cloud’s list is behind the worker', async () => {
  const mine = recipientWorker({ incoming: [heldChat({ completed: true })] });
  await start(fakeCloud([inbound({ status: 'accepted' })]), mine.routes);
  expect(await row('taken')).toBeVisible();
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
});

it('shows changed files once before it opens a chat that was taken over', async () => {
  const mine = recipientWorker({ incoming: [heldChat({ completed: true })], changed: true });
  const edited = { total: 1, items: [{ kind: 'modified' as const, path: 'src/edited.ts' }] };
  const checkout = reviewOf({ manifest: { fingerprint: 'e'.repeat(64), head: 'a1b2c3d4' } as never, unstaged: edited });
  await start(fakeCloud([]), {
    ...mine.routes,
    'POST /api/projects/p1/continuations/review': { ...checkout, path: '~/work' },
  });
  await row('taken');
  press(TITLE);
  expect(await screen.findByRole('dialog')).toHaveTextContent('src/edited.ts');
  expect(fake.opened).not.toHaveBeenCalled();
  mine.state.changed = false;
  press('Use these files');
  await waitFor(() => expect(fake.opened).toHaveBeenCalledWith('local', 'dest-chat'));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it.each(['withdrawn', 'declined', 'expired'] as const)('drops a copy whose offer was %s meanwhile', async (status) => {
  const mine = recipientWorker({ incoming: [heldChat()] });
  await start(fakeCloud([inbound({ status })]), mine.routes);
  await waitFor(() => expect(mine.state.incoming).toEqual([]));
  await nothing();
});

it('drops the copy of a chat that another of the person’s workers took', async () => {
  const mine = recipientWorker({ incoming: [heldChat()] });
  await start(fakeCloud([inbound({ status: 'completed', completedKey: 'another worker' })]), mine.routes);
  await waitFor(() => expect(mine.state.incoming).toEqual([]));
  await nothing();
});

it('drops a copy whose offer ended when the person lost the project', async () => {
  const mine = recipientWorker({ incoming: [heldChat()] });
  const cloud = fakeCloud([]);
  cloud.state.unlisted = [inbound({ status: 'withdrawn' })];
  await start(cloud, mine.routes);
  await waitFor(() => expect(mine.state.incoming).toEqual([]));
});

it('lets the person open a copy whose project was deleted', async () => {
  const cloud = fakeCloud([]);
  cloud.state.projectDeleted = true;
  await start(cloud, recipientWorker({ incoming: [heldChat()] }).routes);
  expect(await row('taken')).toBeVisible();
});

it('keeps a copy while Cloud says nothing about its offer', async () => {
  const steps = await start(fakeCloud([]), recipientWorker({ incoming: [heldChat()] }).routes);
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 50))));
  expect(steps('worker discard')).toEqual([]);
});

const MAC = 'http://127.0.0.1:0';
const accepted = offerOf({ status: 'accepted', decidedAt: 'then' });
const waiting = {
  ...devicePeer,
  role: 'viewer',
  projectId: accepted.projectId,
  sourceId: null,
  handoffId: 'o1',
  trusted: false,
  code: '12345'.repeat(12),
  firstSeenAt: '2026-12-23T09:00:00.000Z',
};
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

/** Olivia accepted, but the worker at `origin` doesn't know her device. */
async function refused(origin: string, chat?: ReactNode) {
  vi.useFakeTimers();
  const cloud = fakeCloud([accepted]);
  cloud.state.waiting = [grantOf(accepted, 'olivia-key')];
  const serve = `POST ${origin}/api/chats/c1/move/offer/serve`;
  let trusted = false;
  await start(
    cloud,
    {
      ...senderWorker(origin, accepted).routes,
      [serve]: () => (trusted ? null : untrusted('unverified')()),
      'GET /api/chats/c1': { id: 'c1', projectId: 'p1' },
      'GET /api/relay/unverified': () => (trusted ? [] : [waiting]),
      'POST /api/relay/trust': () => {
        trusted = true;
        return null;
      },
    },
    chat,
  );
  await pass(0);
  const again = async (nowTrusted: boolean) => {
    trusted = nowTrusted;
    cloud.state.waiting = [grantOf(accepted, 'olivia-key')];
    await pass(5000);
  };
  return { cloud, again };
}

it('asks to check the recipient’s device in the chat, until a transfer starts', async () => {
  const { again } = await refused(MAC);
  expect(screen.getByTestId('needs-you-device-o1')).toHaveTextContent('Check Olivia’s new device');
  press(TITLE);
  expect(fake.thread).toHaveBeenCalledWith('c1');
  await again(false);
  expect(screen.getByTestId('needs-you-device-o1')).toBeVisible();
  await again(true);
  expect(screen.queryByTestId('needs-you-device-o1')).toBeNull();
});

it('stops asking once the device is trusted in the chat', async () => {
  await refused(MAC, <MoveAwareComposer variant="main" readOnly={false} />);
  expect(screen.getByTestId('needs-you-device-o1')).toBeVisible();
  press('Check device…');
  press('Trust this device');
  await pass(0);
  expect(screen.queryByTestId('needs-you-device-o1')).toBeNull();
});

it('stops asking about the device once the offer is over', async () => {
  const { cloud } = await refused(MAC);
  cloud.state.offers = [offerOf({ status: 'withdrawn' })];
  await pass(16_000);
  expect(screen.queryByTestId('needs-you-device-o1')).toBeNull();
});

it('switches to the worker that has the chat to check a device there', async () => {
  fake.paired = [{ id: 'studio', label: 'Studio server' }];
  const listed = { id: 'c1', title: TITLE, custom: { projectId: 'p1' } };
  const studio = { items: [listed], projects: [], bots: {}, unread: [], online: true };
  useWorkerSessions.setState({ workers: { studio } as never });
  await refused('http://studio');
  press(TITLE);
  await pass(0);
  expect(fake.change.mock.lastCall?.[0]).toMatchObject({ id: 'studio' });
  expect(fake.thread).not.toHaveBeenCalled();
});

it('asks the sender to settle what holds an accepted chat up, but not to wait for its agent', async () => {
  vi.useFakeTimers();
  const studio = senderWorker(MAC, accepted);
  studio.state.prepared = { state: 'blocked', by: 'busy', code: null, message: 'working' };
  await start(fakeCloud([accepted]), studio.routes);
  await pass(0);
  expect(screen.queryByTestId('needs-you-held-o1')).toBeNull();
  studio.state.prepared = { state: 'blocked', by: 'files', code: 'move_symlink', message: 'src/link' };
  await pass(5000);
  expect(screen.getByTestId('needs-you-held-o1')).toHaveTextContent('Olivia accepted, but it can’t go yet');
  press(TITLE);
  expect(fake.thread).toHaveBeenCalledWith('c1');
  studio.state.prepared = { state: 'ready' };
  await pass(16_000);
  expect(screen.queryByTestId('needs-you-held-o1')).toBeNull();
});
