import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import { refreshCloud } from '../../cloud/workspace';
import { OfferSync } from '../OfferSync';
import { refreshOffers, useOffersStore } from '../offers';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { fakeCloud } from './fake-cloud';
import { devicePeer, offerOf } from './hand-off-fixtures';
import { show, signIn } from './hand-off-harness';

vi.mock('../../chat/runtime/chat-extras', () => ({
  useChatExtras: () => ({ state: { chatConfig: { id: 'c1', projectId: 'p1' } } }),
}));
vi.mock('../../chat/thread/DesktopThreadComposer', () => ({
  DesktopThreadComposer: () => <textarea aria-label="Message" />,
}));
vi.mock('../../chat/composer/strips/BottomStrip', () => ({ BottomStrip: () => null }));
vi.mock('../../daemon/active-daemon-context', () => ({ useDaemonSwitch: () => vi.fn() }));
vi.mock('../../project-workers/use-workspaces', () => ({ useGranted: () => undefined }));
vi.mock('../../daemon/use-daemon-registry', () => ({
  useRemoteDaemons: () => [],
  remoteDaemonsLoaded: () => false,
  peekRemoteDaemons: () => [],
  daemonTarget: async (id: string) => ({ id, kind: 'local', label: 'This Mac', baseUrl: 'http://mac', token: null }),
}));

const { MoveAwareComposer } = await import('../MoveAwareComposer');
const { TakeOverDialog } = await import('../TakeOverDialog');

const composer = () => screen.queryByRole('textbox', { name: 'Message' });
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const inbound = (over: Partial<CloudHandoffOffer> = {}) =>
  offerOf({ ownerId: 'm-olivia', recipientId: 'm-ana', ...over });

afterEach(() => {
  vi.useRealTimers();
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
  ['pending', 'Waiting for Olivia to take over. What you do until then goes along.'],
  ['accepted', 'Olivia accepted. The session moves while both workers are online.'],
  ['declined', 'Olivia declined. The session is still yours.'],
  ['expired', 'Olivia didn’t answer within a week. The session is still yours.'],
] as const)('says an offer was %s and leaves the chat with its owner', async (status, text) => {
  await signIn(fakeCloud([offerOf({ status })]));
  show(<MoveAwareComposer variant="main" readOnly={false} />);
  expect(await screen.findByText(text)).toBeVisible();
  expect(composer()).toBeVisible();
});

it('asks the sender to check the recipient’s device while an accepted chat waits', async () => {
  const peer = { ...devicePeer, role: 'viewer', projectId: 'cloud-north', trusted: false, code: '12345'.repeat(12) };
  const waiting = [
    { ...peer, sourceId: null, handoffId: 'o1', firstSeenAt: '2026-12-23T09:00:00.000Z' },
    { ...peer, publicKey: 'other', sourceId: null, handoffId: 'o2', firstSeenAt: '2026-12-23T09:00:00.000Z' },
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
  expect(await screen.findByText(/Olivia took this session over · This original is read-only/)).toBeVisible();
  expect(composer()).toBeNull();
  expect(screen.queryByRole('button', { name: 'Open chat' })).toBeNull();
});

it.each([
  ['pending', 'Accept and copy'],
  ['accepted', 'Continue'],
] as const)('lets the recipient decline an offer that is %s while the sender is offline', async (status, next) => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const cloud = fakeCloud([inbound({ status })], 'm-ana', false);
  await signIn(cloud);
  const close = vi.fn();
  show(<TakeOverDialog offer={inbound({ status })} close={close} />);
  expect(await screen.findByText('Connecting to Olivia’s worker…')).toBeVisible();
  await act(async () => void (await vi.advanceTimersByTimeAsync(31_000)));
  expect(screen.getByText(/on Olivia’s worker, which is offline\. You can take it over when it’s back/)).toBeVisible();
  expect(screen.getByRole('button', { name: next })).toBeDisabled();
  press('Decline');
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(cloud.state.offers[0]!.status).toBe('declined');
});

it('keeps the dialog open with the reason when declining fails', async () => {
  const cloud = fakeCloud([inbound()]);
  await signIn(cloud);
  const { transport } = cloud.account;
  let lost = true;
  Object.assign(cloud.account, {
    transport: ((request) =>
      lost && request.path.endsWith('/decline')
        ? Promise.reject(new TypeError('Failed to fetch'))
        : transport(request)) satisfies typeof transport,
  });
  const close = vi.fn();
  show(<TakeOverDialog offer={inbound()} close={close} />);
  press('Decline');
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t decline. Couldn’t connect');
  expect(close).not.toHaveBeenCalled();
  lost = false;
  press('Try again');
  await waitFor(() => expect(close).toHaveBeenCalled());
});

it('tells the recipient when the sender withdrew the offer', async () => {
  const cloud = fakeCloud([inbound()]);
  await signIn(cloud);
  show(<TakeOverDialog offer={inbound()} close={vi.fn()} />);
  cloud.state.offers = [inbound({ status: 'withdrawn' })];
  await act(async () => void (await refreshOffers(cloud.account, cloud.project.id)));
  expect(screen.getByText('Olivia withdrew this offer.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Accept and copy' })).toBeNull();
});

it('ends an open hand-off when the recipient is removed from the project', async () => {
  const cloud = fakeCloud([inbound({ status: 'accepted' })]);
  await signIn(cloud);
  show(
    <>
      <OfferSync />
      <TakeOverDialog offer={inbound({ status: 'accepted' })} close={vi.fn()} />
    </>,
  );
  cloud.state.offers = [];
  // Without its title, as Cloud answers once the project is deleted.
  cloud.state.unlisted = [inbound({ status: 'withdrawn', title: '' })];
  cloud.state.left = true;
  await act(refreshCloud);
  expect(await screen.findByText('You’re no longer in this project. The session stays with Olivia.')).toBeVisible();
  expect(useOffersStore.getState().projects[cloud.project.id]!.offers[0]!.title).toBe(inbound().title);
  expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull();
});
