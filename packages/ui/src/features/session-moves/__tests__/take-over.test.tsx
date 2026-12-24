/** Taking over a chat another member offered, up to the point where it opens. Only the network is fake. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import { boundProject } from '../../cloud/workspace';
import { refreshOffers } from '../offers';
import { fakeCloud } from './fake-cloud';
import { devicePeer, offerOf, Refusal, reviewOf, type Routes } from './hand-off-fixtures';
import { show, signIn } from './hand-off-harness';
import { heldChat, recipientWorker } from './person-worker';

const fake = vi.hoisted(() => ({ opened: vi.fn(), change: vi.fn(), granted: vi.fn() }));
vi.mock('@/lib/session-nav', () => ({ openSessionOn: fake.opened }));
vi.mock('@/lib/toast', () => ({ mfToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('../../daemon/active-daemon-context', () => ({ useDaemonSwitch: () => fake.change }));
vi.mock('../../project-workers/use-workspaces', () => ({ useGranted: () => fake.granted() }));
vi.mock('../../daemon/use-daemon-registry', () => ({
  useRemoteDaemons: () => [],
  remoteDaemonsLoaded: () => true,
  peekRemoteDaemons: () => [],
  daemonTarget: async (id: string) => ({ id, kind: 'local', label: 'This Mac', baseUrl: 'http://mac', token: null }),
}));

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
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  fake.granted.mockReset();
});

const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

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
  const files = await screen.findByRole('region', { name: 'Files' });
  expect(files).toHaveTextContent('src/cart/discount.ts');
  expect(files).toHaveTextContent('Apply the discount before tax');
  files.focus();
  expect(files).toHaveFocus();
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

it.each<[string, object | undefined, string]>([
  ['starts on the only worker there is', { workers: [] }, 'This Mac'],
  [
    'asks when there is another',
    { workers: [{ workspaceId: 'w1', name: 'Shop server' }] },
    'Choose one of your workers',
  ],
  ['asks while the project’s workers are unknown', undefined, 'Choose one of your workers'],
])('%s', async (_, granted, shown) => {
  fake.granted.mockReturnValue(granted);
  await open();
  await act(async () => undefined);
  expect(screen.getByRole('combobox', { name: 'Run on' })).toHaveTextContent(shown);
});

it('waits for the sender’s worker, and copies once it is back', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const { cloud } = await open(recipientWorker(), inbound());
  await chooseThisMac();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Accept and copy' })).toBeEnabled());
  cloud.state.online = false;
  press('Accept and copy');
  expect(await screen.findByText('Connecting to Olivia’s worker…')).toBeVisible();
  await pass(29_000);
  expect(screen.queryByText(/offline/)).toBeNull();
  await pass(2000);
  expect(screen.getByText(/Waiting for Olivia’s worker, which is offline/)).toBeVisible();
  expect(screen.getAllByRole('button', { name: 'Close' })[0]).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled();
  cloud.state.online = true;
  await pass(5000);
  expect(await screen.findByTestId('take-over-review')).toBeVisible();
});

it('doesn’t call a sender offline who only has yet to send', async () => {
  const { cloud } = await open();
  await chooseThisMac();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Accept and copy' })).toBeEnabled());
  cloud.state.unbound = true;
  press('Accept and copy');
  expect(await screen.findByTestId('take-over-waiting')).toHaveTextContent(
    'Waiting for Olivia’s worker to send the chat',
  );
});

it('says when the files didn’t arrive, and tries again with a new grant', async () => {
  const mine = recipientWorker({ arrives: { state: 'failed', error: 'The connection closed.' } as never });
  await copy(mine);
  expect(await screen.findByRole('alert')).toHaveTextContent(/didn’t arrive.*The connection closed\. Try again\./);
  mine.state.arrives = recipientWorker().state.arrives;
  press('Continue');
  expect(await screen.findByTestId('take-over-review')).toBeVisible();
  expect(new Set(mine.state.tickets).size).toBe(2);
});

it('clones the project the sender named when this worker lacks it, and shares it there too', async () => {
  const { cloud, network } = await open(recipientWorker(), inbound(), {
    'GET /api/projects': [],
    'POST /api/projects/clones': { id: 'x', url: 'u', folder: 'f', status: 'done', projectId: 'cloned' },
    'POST /api/projects/cloned/continuations/take-over': new Refusal(409, 'Couldn’t prepare this checkout.'),
  });
  await chooseThisMac();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Accept and copy' })).toBeEnabled());
  press('Accept and copy');
  await screen.findByRole('alert');
  const cloned = network.calls.find((call) => call.key === 'POST /api/projects/clones')!.body;
  expect(cloned).toMatchObject({ url: 'https://example.com/north.git', folder: '~/North' });
  expect(boundProject(cloud.account, cloud.project, 'local')).toBe('cloned');
});

it('puts the code into the project a member joined with, instead of beside it', async () => {
  const joined = { id: 'p1', name: 'North', path: '/home/ana/Mainframe/Projects/north-p1', kind: 'named', git: false };
  const other = { id: 'p2', name: 'Notes', path: '/home/ana/projects/notes', kind: 'path', git: true };
  const { network } = await open(recipientWorker(), inbound(), {
    'GET /api/projects': [joined, other],
    'POST /api/projects/clones': { id: 'x', url: 'u', folder: 'f', status: 'done', projectId: 'p1' },
  });
  await chooseThisMac();
  expect(await screen.findByText(/^North has no code on this Mac yet\./)).toBeVisible();
  expect(screen.getByRole('combobox', { name: 'Project on this Mac' })).toHaveTextContent('North');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Accept and copy' })).toBeEnabled());
  press('Accept and copy');
  expect(await screen.findByTestId('take-over-review')).toBeVisible();
  const cloned = network.calls.find((call) => call.key === 'POST /api/projects/clones')!.body;
  expect(cloned).toMatchObject({ folder: '/home/ana/Mainframe/Projects/North', projectId: 'p1' });
});

it('continues where it stopped: files that arrived are not sent for again', async () => {
  const mine = recipientWorker();
  mine.state.arrival = mine.state.arrives;
  const { steps } = await copy(mine, accepted());
  expect(await screen.findByTestId('take-over-review')).toBeVisible();
  expect(steps('cloud accept', 'cloud POST relay', 'worker receive')).toEqual([]);
});

it('finishes a copy that was interrupted before it shows the files', async () => {
  const mine = recipientWorker({ incoming: [heldChat()], unfinished: true });
  const { steps } = await open(mine, accepted());
  await chooseThisMac();
  expect(await screen.findByTestId('take-over-review')).toBeVisible();
  expect(steps('worker receive', 'worker take-over')).toEqual(['worker take-over']);
});

it('lets the person choose again once the worker removed a copy it couldn’t finish', async () => {
  const mine = recipientWorker({ incoming: [heldChat()], unfinished: true, cannotPrepare: 'freed' });
  mine.state.arrival = mine.state.arrives;
  await open(mine, accepted());
  await chooseThisMac();
  const again = await screen.findByRole('button', { name: 'Continue' });
  await waitFor(() => expect(again).toBeEnabled());
  mine.state.cannotPrepare = undefined;
  fireEvent.click(again);
  expect(await screen.findByTestId('take-over-review')).toBeVisible();
});

it('opens nothing here when another of the person’s workers took the chat first', async () => {
  const { cloud, steps } = await copy();
  await screen.findByTestId('take-over-review');
  cloud.state.offers = [inbound({ status: 'completed', completedKey: 'another worker' })];
  press('Take over');
  expect(await screen.findByText(/You took this chat over on another of your workers/)).toBeVisible();
  expect(screen.queryByTestId('take-over-review')).toBeNull();
  await waitFor(() => expect(steps('worker discard')).toHaveLength(1));
  expect(steps('worker activate')).toEqual([]);
});

it('drops the copy when the sender takes the chat back during the transfer', async () => {
  const mine = recipientWorker({ arrives: { state: 'receiving' } as never });
  const { cloud, steps } = await copy(mine);
  expect(await screen.findByText(/Copying the conversation and files to this Mac/)).toBeVisible();
  cloud.state.offers = [inbound({ status: 'withdrawn' })];
  await act(async () => void (await refreshOffers(cloud.account, cloud.project.id)));
  expect(await screen.findByText('Olivia withdrew this offer.')).toBeVisible();
  await waitFor(() => expect(steps('worker discard')).toHaveLength(1));
  expect(steps('worker take-over', 'cloud complete', 'worker activate')).toEqual([]);
});

it('drops the copy and activates nothing when the sender takes the chat back during the review', async () => {
  const { cloud, steps } = await copy();
  await screen.findByTestId('take-over-review');
  cloud.state.offers = [inbound({ status: 'withdrawn' })];
  press('Take over');
  expect(await screen.findByText('Olivia withdrew this offer.')).toBeVisible();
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
