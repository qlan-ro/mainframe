import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import { refreshOffers } from '../offers';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { devicePeer, fakeCloud, FINGERPRINT, offerOf, reviewOf, untrusted, type Routes } from './hand-off-fixtures';
import { show, signIn } from './hand-off-harness';

const fake = vi.hoisted(() => ({ opened: vi.fn(), change: vi.fn(), success: vi.fn() }));
vi.mock('../../chat/runtime/chat-extras', () => ({
  useChatExtras: () => ({ state: { chatConfig: { id: 'c1', projectId: 'p1' } } }),
}));
vi.mock('../../chat/thread/DesktopThreadComposer', () => ({
  DesktopThreadComposer: () => <textarea aria-label="Message" />,
}));
vi.mock('../../chat/composer/strips/BottomStrip', () => ({ BottomStrip: () => null }));
vi.mock('@/lib/session-nav', () => ({ openSessionOn: fake.opened }));
vi.mock('@/lib/toast', () => ({ mfToast: { success: fake.success, error: vi.fn(), info: vi.fn() } }));
vi.mock('../../daemon/active-daemon-context', () => ({ useDaemonSwitch: () => fake.change }));
vi.mock('../../project-workers/use-workspaces', () => ({ useGranted: () => undefined }));
vi.mock('../../daemon/use-daemon-registry', () => ({
  useRemoteDaemons: () => [],
  peekRemoteDaemons: () => [],
  daemonTarget: async (id: string) => ({ id, kind: 'local', label: 'This Mac', baseUrl: 'http://mac', token: null }),
}));

const { MoveAwareComposer } = await import('../MoveAwareComposer');
const { IncomingOffers } = await import('../IncomingOffers');
const { TakeOverDialog } = await import('../TakeOverDialog');

const composer = () => screen.queryByRole('textbox', { name: 'Message' });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const inbound = (over: Partial<CloudHandoffOffer> = {}) =>
  offerOf({ ownerId: 'm-olivia', recipientId: 'm-ana', ...over });

beforeEach(() => {
  // jsdom has no layout; Radix's select asks for these when it opens.
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.scrollIntoView = () => undefined;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.each(['pending', 'accepted'] as const)('lets the owner keep working and take back a %s offer', async (status) => {
  const cloud = fakeCloud([offerOf({ status })]);
  await signIn(cloud);
  show(<MoveAwareComposer variant="main" readOnly={false} />);
  expect(await screen.findByTestId('offer-banner')).toBeVisible();
  expect(composer()).toBeVisible();
  press('Take back');
  await waitFor(() => expect(screen.queryByTestId('offer-banner')).toBeNull());
  expect(cloud.state.offers[0]!.status).toBe('withdrawn');
  expect(composer()).toBeVisible();
});

it.each([
  ['pending', 'Waiting for Olivia to take over. You can keep working until then.'],
  ['accepted', 'Olivia accepted. The chat moves while both workers are online.'],
  ['declined', 'Olivia declined. The chat is still yours.'],
  ['expired', 'Olivia didn’t answer within a week. The chat is still yours.'],
] as const)('says an offer was %s and leaves the chat with its owner', async (status, text) => {
  await signIn(fakeCloud([offerOf({ status })]));
  show(<MoveAwareComposer variant="main" readOnly={false} />);
  expect(await screen.findByText(text)).toBeVisible();
  expect(composer()).toBeVisible();
});

it('asks the sender to check the recipient’s device while an accepted chat waits', async () => {
  const peer = { ...devicePeer, role: 'viewer', projectId: 'cloud-north', trusted: false, code: '12345'.repeat(12) };
  const waiting = [
    { ...peer, sourceId: null, firstSeenAt: '2026-12-23T09:00:00.000Z' },
    { ...peer, publicKey: 'reader', sourceId: 'another-chat', firstSeenAt: '2026-12-23T09:00:00.000Z' },
  ];
  await signIn(fakeCloud([offerOf({ status: 'accepted' })]), { 'GET /api/relay/unverified': waiting });
  show(
    <DaemonPortProvider port={31999}>
      <MoveAwareComposer variant="main" readOnly={false} />
    </DaemonPortProvider>,
  );
  expect(await screen.findByText(/new device can’t receive the session you handed over/)).toBeVisible();
  expect(screen.getAllByRole('button', { name: 'Check device…' })).toHaveLength(1);
});

it('keeps a dismissed answer away', async () => {
  await signIn(fakeCloud([offerOf({ status: 'declined' })]));
  const { unmount } = show(<MoveAwareComposer variant="main" readOnly={false} />);
  await screen.findByTestId('offer-banner');
  press('Dismiss');
  expect(screen.queryByTestId('offer-banner')).toBeNull();
  unmount();
  show(<MoveAwareComposer variant="main" readOnly={false} />);
  await act(async () => undefined);
  expect(screen.queryByTestId('offer-banner')).toBeNull();
});

it.each([
  ['Cloud', [offerOf({ status: 'completed' })], null],
  ['the worker alone', [], { moveId: 'm1', workerId: 'member:m-olivia', projectId: 'x', fingerprint: 'f' }],
] as const)('makes the original read-only once %s says the person took over', async (_, offers, link) => {
  await signIn(fakeCloud([...offers]), { 'GET /api/chats/c1/move': link });
  show(<MoveAwareComposer variant="main" readOnly={false} />);
  expect(await screen.findByText(/Olivia took this chat over · This original is read-only/)).toBeVisible();
  expect(composer()).toBeNull();
  expect(screen.queryByRole('button', { name: 'Open chat' })).toBeNull();
});

it('lists what others hand over, and declines it', async () => {
  const cloud = fakeCloud([inbound(), offerOf({ id: 'sent' })]);
  await signIn(cloud);
  show(<IncomingOffers localId="p1" />);
  expect(screen.getAllByRole('listitem')).toHaveLength(1);
  expect(screen.getByRole('listitem')).toHaveTextContent('Olivia handed you “Fix the checkout total”');
  press('Decline');
  await waitFor(() => expect(screen.queryByRole('list')).toBeNull());
  expect(cloud.state.offers.find((o) => o.id === 'o1')!.status).toBe('declined');
});

it('keeps an offer from an offline sender and says why it has to wait', async () => {
  await signIn(fakeCloud([inbound()], 'm-ana', false));
  show(<IncomingOffers />);
  expect(
    await screen.findByText(/on Olivia’s worker, which is offline\. You can take it over when it’s back/),
  ).toBeVisible();
  expect(screen.getByRole('button', { name: 'Take over…' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled();
});

async function chooseThisMac() {
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Run on' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: 'This Mac' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Accept and copy' })).toBeEnabled());
}

it('shows the files that arrived before the chat becomes the recipient’s', async () => {
  const cloud = fakeCloud([inbound()]);
  const north = [{ id: 'p1', name: 'North', path: '~/projects/north' }];
  const worker = await signIn(cloud, { 'GET /api/projects': north });
  const close = vi.fn();
  show(<TakeOverDialog offer={inbound()} close={close} />);
  await chooseThisMac();
  press('Accept and copy');
  expect(await screen.findByTestId('take-over-review')).toHaveTextContent('src/cart/discount.ts');
  expect(cloud.state.offers[0]!.status).toBe('accepted');
  const asked = worker.calls.find((call) => call.key.endsWith('/take-over'))!.body;
  expect(asked).toMatchObject({ projectId: 'p1', adapterId: 'claude', offer: { id: 'o1', decidedAt: 'now' } });
  expect(worker.calls.some((call) => call.key.endsWith('/activate'))).toBe(false);
  press('Take over');
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(cloud.state.offers[0]!.status).toBe('completed');
  expect(fake.opened).toHaveBeenCalledWith('local', 'dest-chat');
});

async function copyTo(cloud: ReturnType<typeof fakeCloud>, routes: Routes) {
  const north = [{ id: 'p1', name: 'North', path: '~/projects/north' }];
  const worker = await signIn(cloud, { 'GET /api/projects': north, ...routes });
  show(<TakeOverDialog offer={inbound()} close={vi.fn()} />);
  await chooseThisMac();
  press('Accept and copy');
  return worker;
}
const receipt = { projectId: 'p1', moveId: 'move-1', fingerprint: FINGERPRINT };
const checkout = { ...reviewOf(), path: '~/projects/north/.worktrees/checkout' };

it('drops the copy and activates nothing when the sender takes the chat back during the review', async () => {
  const cloud = fakeCloud([inbound()]);
  const worker = await copyTo(cloud, {
    'POST /api/projects/continuations/take-over': receipt,
    'POST /api/projects/p1/continuations/review': checkout,
    'POST /api/projects/p1/continuations/discard': true,
  });
  await screen.findByTestId('take-over-review');
  cloud.state.offers = [inbound({ status: 'withdrawn' })];
  press('Take over');
  expect(await screen.findByText('Olivia took this chat back.')).toBeVisible();
  expect(screen.queryByTestId('take-over-review')).toBeNull();
  await waitFor(() => expect(worker.calls.some((call) => call.key.endsWith('/discard'))).toBe(true));
  expect(worker.calls.some((call) => call.key.endsWith('/activate'))).toBe(false);
});

it('compares a code before it takes a chat from an unknown device, then copies it', async () => {
  let trusted = false;
  const worker = await copyTo(fakeCloud([inbound()]), {
    'POST /api/projects/continuations/take-over': () => (trusted ? receipt : untrusted('unverified')()),
    'POST /api/projects/p1/continuations/review': checkout,
    'POST /api/relay/trust': () => ((trusted = true), null),
  });
  await screen.findByTestId('take-over-unverified');
  press('Check device…');
  press('Trust this device');
  expect(await screen.findByTestId('take-over-review')).toBeVisible();
  expect(worker.calls.find((call) => call.key.endsWith('/relay/trust'))!.body).toEqual(devicePeer);
});

it('shows the code while the sender has yet to trust this device, and copies once they do', async () => {
  let known = false;
  await copyTo(fakeCloud([inbound()]), {
    'POST /api/projects/continuations/take-over': () => (known ? receipt : untrusted('waiting-for-owner')()),
    'POST /api/projects/p1/continuations/review': checkout,
  });
  expect(await screen.findByTestId('take-over-waiting-for-owner')).toHaveTextContent('12345');
  known = true;
  expect(await screen.findByTestId('take-over-review', {}, { timeout: 7000 })).toBeVisible();
}, 10_000);

it('tells the recipient when the sender took the chat back', async () => {
  const cloud = fakeCloud([inbound()]);
  await signIn(cloud);
  show(<TakeOverDialog offer={inbound()} close={vi.fn()} />);
  cloud.state.offers = [inbound({ status: 'withdrawn' })];
  await act(async () => void (await refreshOffers(cloud.account, cloud.project.id)));
  expect(screen.getByText('Olivia took this chat back.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Accept and copy' })).toBeNull();
});
