import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import { refreshOffers } from '../offers';
import { fakeCloud, offerOf } from './hand-off-fixtures';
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

it('lets the owner keep working while an offer waits, and take it back', async () => {
  const cloud = fakeCloud([offerOf()]);
  await signIn(cloud);
  show(<MoveAwareComposer variant="main" readOnly={false} />);
  expect(await screen.findByText('Waiting for Olivia to take over. You can keep working until then.')).toBeVisible();
  expect(composer()).toBeVisible();
  press('Take back');
  await waitFor(() => expect(screen.queryByTestId('offer-banner')).toBeNull());
  expect(cloud.state.offers[0]!.status).toBe('withdrawn');
  expect(composer()).toBeVisible();
});

it.each([
  ['accepted', 'Olivia accepted. The chat moves while both workers are online.'],
  ['declined', 'Olivia declined. The chat is still yours.'],
  ['expired', 'Olivia didn’t answer within a week. The chat is still yours.'],
] as const)('says an offer was %s and leaves the chat with its owner', async (status, text) => {
  await signIn(fakeCloud([offerOf({ status })]));
  show(<MoveAwareComposer variant="main" readOnly={false} />);
  expect(await screen.findByText(text)).toBeVisible();
  expect(composer()).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Take back' })).toBeNull();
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
  expect(fake.opened).toHaveBeenCalledWith('local', 'dest-chat');
});

it('tells the recipient when the sender took the chat back', async () => {
  const cloud = fakeCloud([inbound()]);
  await signIn(cloud);
  show(<TakeOverDialog offer={inbound()} close={vi.fn()} />);
  cloud.state.offers = [inbound({ status: 'withdrawn' })];
  await act(async () => void (await refreshOffers(cloud.account, cloud.project.id)));
  expect(screen.getByText('Olivia took this chat back.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Accept and copy' })).toBeNull();
});
