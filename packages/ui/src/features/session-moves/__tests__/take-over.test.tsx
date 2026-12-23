/** Taking over a chat another member offered, up to the point where it opens. Only the network is fake. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import { refreshOffers } from '../offers';
import { devicePeer, fakeCloud, offerOf, reviewOf, type Routes } from './hand-off-fixtures';
import { show, signIn } from './hand-off-harness';
import { heldChat, recipientWorker } from './person-worker';

const fake = vi.hoisted(() => ({ opened: vi.fn(), change: vi.fn() }));
vi.mock('@/lib/session-nav', () => ({ openSessionOn: fake.opened }));
vi.mock('@/lib/toast', () => ({ mfToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('../../daemon/active-daemon-context', () => ({ useDaemonSwitch: () => fake.change }));
vi.mock('../../project-workers/use-workspaces', () => ({ useGranted: () => undefined }));
vi.mock('../../daemon/use-daemon-registry', () => ({
  useRemoteDaemons: () => [],
  peekRemoteDaemons: () => [],
  daemonTarget: async (id: string) => ({ id, kind: 'local', label: 'This Mac', baseUrl: 'http://mac', token: null }),
}));

const { IncomingOffers } = await import('../IncomingOffers');
const { OfferSync } = await import('../OfferSync');
const { TakeOverDialog } = await import('../TakeOverDialog');

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const inbound = (over: Partial<CloudHandoffOffer> = {}) =>
  offerOf({ ownerId: 'm-olivia', recipientId: 'm-ana', ...over });
const accepted = () => inbound({ status: 'accepted', decidedAt: 'then' });

beforeEach(() => {
  // jsdom has no layout; Radix's select asks for these when it opens.
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.scrollIntoView = () => undefined;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function chooseThisMac() {
  fireEvent.keyDown(screen.getByRole('combobox', { name: 'Run on' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('option', { name: 'This Mac' }));
}

async function open(mine = recipientWorker(), offer = inbound(), routes: Routes = {}) {
  const cloud = fakeCloud([offer]);
  const network = await signIn(cloud, { ...mine.routes, ...routes });
  const close = vi.fn();
  const view = show(<TakeOverDialog offer={offer} close={close} />);
  const steps = (...names: string[]) => cloud.log.filter((step) => names.includes(step));
  return { cloud, network, close, view, steps, mine };
}

async function copy(...args: Parameters<typeof open>) {
  const opened = await open(...args);
  await chooseThisMac();
  const start = await screen.findByRole('button', { name: /^(Accept and copy|Continue)$/ });
  await waitFor(() => expect(start).toBeEnabled());
  fireEvent.click(start);
  return opened;
}

it('shows the files first, and completes the offer in Cloud before the chat becomes one here', async () => {
  const { cloud, network, close, steps } = await copy();
  expect(await screen.findByTestId('take-over-review')).toHaveTextContent('src/cart/discount.ts');
  expect(cloud.state.offers[0]!.status).toBe('accepted');
  const received = network.calls.find((call) => call.key.endsWith('/receive'))!.body;
  expect(received).toMatchObject({ offer: { id: 'o1', decidedAt: 'now', ownerId: 'm-olivia' } });
  expect(network.calls.find((call) => call.key.endsWith('/take-over'))!.body).toEqual({
    offerId: 'o1',
    adapterId: 'claude',
  });
  expect(steps('cloud complete', 'worker activate')).toEqual([]);
  press('Take over');
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(steps('cloud complete', 'worker activate')).toEqual(['cloud complete', 'worker activate']);
  expect(network.calls.find((call) => call.key.endsWith('/activate'))!.body).toHaveProperty(
    'reviewedFingerprint',
    reviewOf().git.manifest.fingerprint,
  );
  expect(fake.opened).toHaveBeenCalledWith('local', 'dest-chat');
});

it('carries on when the answer to completing the offer is lost', async () => {
  const { cloud, close, steps } = await copy();
  await screen.findByTestId('take-over-review');
  cloud.state.loseComplete = true;
  press('Take over');
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(steps('cloud complete', 'worker activate')).toEqual(['cloud complete', 'worker activate']);
});

it('waits for the sender’s worker, and copies once it is back', async () => {
  const { cloud } = await open(recipientWorker(), inbound());
  await chooseThisMac();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Accept and copy' })).toBeEnabled());
  cloud.state.online = false;
  press('Accept and copy');
  expect(await screen.findByText(/Waiting for Olivia’s worker, which is offline/)).toBeVisible();
  expect(screen.getAllByRole('button', { name: 'Close' })[0]).toBeEnabled();
  cloud.state.online = true;
  expect(await screen.findByTestId('take-over-review', {}, { timeout: 7000 })).toBeVisible();
}, 10_000);

it('says when the files didn’t arrive, and tries again with a new grant', async () => {
  const mine = recipientWorker({ arrives: { state: 'failed', error: 'The connection closed.' } as never });
  await copy(mine);
  expect(await screen.findByRole('alert')).toHaveTextContent(/didn’t arrive.*The connection closed\. Try again\./);
  mine.state.arrives = recipientWorker().state.arrives;
  press('Continue');
  expect(await screen.findByTestId('take-over-review')).toBeVisible();
  expect(new Set(mine.state.tickets).size).toBe(2);
});

it('clones the project the sender named when this worker lacks it', async () => {
  const { network } = await open(recipientWorker(), inbound(), {
    'GET /api/projects': [],
    'POST /api/projects/clones': { id: 'x', url: 'u', folder: 'f', status: 'done', projectId: 'p1' },
  });
  await chooseThisMac();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Accept and copy' })).toBeEnabled());
  press('Accept and copy');
  expect(await screen.findByTestId('take-over-review')).toBeVisible();
  const cloned = network.calls.find((call) => call.key === 'POST /api/projects/clones')!.body;
  expect(cloned).toMatchObject({ url: 'https://example.com/north.git', folder: '~/North' });
});

it('continues where it stopped: files that arrived are not sent for again', async () => {
  const mine = recipientWorker();
  mine.state.arrival = mine.state.arrives;
  const { steps } = await copy(mine, accepted());
  expect(await screen.findByTestId('take-over-review')).toBeVisible();
  expect(steps('cloud accept', 'cloud POST relay', 'worker receive')).toEqual([]);
});

it('drops the copy when the sender takes the chat back during the transfer', async () => {
  const mine = recipientWorker({ arrives: { state: 'receiving' } as never });
  const { cloud, steps } = await copy(mine);
  expect(await screen.findByText(/Copying the conversation and files to This Mac/)).toBeVisible();
  cloud.state.offers = [inbound({ status: 'withdrawn' })];
  await act(async () => void (await refreshOffers(cloud.account, cloud.project.id)));
  expect(await screen.findByText('Olivia took this chat back.')).toBeVisible();
  await waitFor(() => expect(steps('worker discard')).toHaveLength(1));
  expect(steps('worker take-over', 'cloud complete', 'worker activate')).toEqual([]);
});

it('drops the copy and activates nothing when the sender takes the chat back during the review', async () => {
  const { cloud, steps } = await copy();
  await screen.findByTestId('take-over-review');
  cloud.state.offers = [inbound({ status: 'withdrawn' })];
  press('Take over');
  expect(await screen.findByText('Olivia took this chat back.')).toBeVisible();
  expect(screen.queryByTestId('take-over-review')).toBeNull();
  await waitFor(() => expect(steps('worker discard')).toHaveLength(1));
  expect(steps('worker activate')).toEqual([]);
});

it('shows files that changed after the look once more before it opens the chat', async () => {
  const mine = recipientWorker();
  let checkout = reviewOf();
  const { close, steps } = await copy(mine, inbound(), {
    'POST /api/projects/p1/continuations/review': () => ({ ...checkout, path: '~/work' }),
  });
  await screen.findByTestId('take-over-review');
  mine.state.changed = true;
  const edited = { total: 1, items: [{ kind: 'modified' as const, path: 'src/edited.ts' }] };
  checkout = reviewOf({ manifest: { fingerprint: 'e'.repeat(64) } as never, unstaged: edited });
  press('Take over');
  expect(await screen.findByText('The files changed since you looked')).toBeVisible();
  expect(screen.getByTestId('take-over-review')).toHaveTextContent('src/edited.ts');
  mine.state.changed = false;
  press('Open chat');
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(steps('cloud complete')).toHaveLength(1);
});

it('compares a code before it takes a chat from an unknown device, then copies with a fresh grant', async () => {
  const { mine, network } = await copy(recipientWorker({ refuses: 'unverified' }));
  await screen.findByTestId('take-over-unverified');
  press('Check device…');
  press('Trust this device');
  expect(await screen.findByTestId('take-over-review')).toBeVisible();
  expect(network.calls.find((call) => call.key.endsWith('/relay/trust'))!.body).toEqual(devicePeer);
  expect(new Set(mine.state.tickets).size).toBe(2);
});

it('shows the code while the sender has yet to trust this device, and copies once they do', async () => {
  const { mine } = await copy(recipientWorker({ refuses: 'waiting-for-owner' }));
  expect(await screen.findByTestId('take-over-waiting-for-owner')).toHaveTextContent('12345');
  mine.state.refuses = undefined;
  expect(await screen.findByTestId('take-over-review', {}, { timeout: 7000 })).toBeVisible();
}, 10_000);

/** The app as it starts again, with what the worker still holds. */
async function restart(offers: CloudHandoffOffer[], held = heldChat()) {
  const cloud = fakeCloud(offers);
  const mine = recipientWorker({ incoming: [held] });
  await signIn(cloud, mine.routes);
  show(
    <>
      <OfferSync />
      <IncomingOffers />
    </>,
  );
  const steps = (...names: string[]) => cloud.log.filter((step) => names.includes(step));
  return { cloud, mine, steps };
}

it.each([
  ['Cloud says it was completed', [inbound({ status: 'completed' })], heldChat()],
  ['only the worker knows it was completed', [], heldChat({ completed: true })],
])('offers an unopened chat again after a restart when %s, and only activates it', async (_, offers, held) => {
  const { cloud } = await restart(offers, held);
  expect(await screen.findByText('“Fix the checkout total” is yours')).toBeVisible();
  press('Open chat');
  await waitFor(() => expect(fake.opened).toHaveBeenCalledWith('local', 'dest-chat'));
  expect(cloud.log).toEqual(['worker activate']);
  await waitFor(() => expect(screen.queryByRole('list')).toBeNull());
});

it('resumes at the review after a restart, on the worker that has the files', async () => {
  const { steps } = await restart([accepted()]);
  expect(await screen.findByText(/It’s on This Mac and ready to look through/)).toBeVisible();
  show(<TakeOverDialog offer={accepted()} close={vi.fn()} />);
  expect(await screen.findByTestId('take-over-review')).toBeVisible();
  expect(steps('cloud accept', 'cloud POST relay', 'worker receive', 'worker take-over')).toEqual([]);
});

it.each(['withdrawn', 'declined', 'expired'] as const)('drops a copy whose offer was %s meanwhile', async (status) => {
  const { mine } = await restart([inbound({ status })]);
  await waitFor(() => expect(mine.state.incoming).toEqual([]));
  expect(screen.queryByRole('list')).toBeNull();
});

it('keeps a copy while Cloud says nothing about its offer', async () => {
  const { steps } = await restart([]);
  await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 50))));
  expect(steps('worker discard')).toEqual([]);
});
