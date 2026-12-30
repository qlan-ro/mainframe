/** An accepted chat on its sender's side: made ready as it is by then, or held up. Only the network is fake. */
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { HandoffPrepared } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import { fakeCloud } from './fake-cloud';
import { FINGERPRINT, grantOf, offerOf, reviewOf, unseenOf, type Routes } from './hand-off-fixtures';
import { show, signIn } from './hand-off-harness';
import { senderWorker } from './person-worker';

const fake = vi.hoisted(() => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/toast', () => ({ mfToast: fake.toast }));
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
  peekRemoteDaemons: () => [],
  daemonTarget: async () => undefined,
}));

const { MoveAwareComposer } = await import('../MoveAwareComposer');
// MoveHost loads it on demand, which can outlast a query's one-second wait on a busy machine.
await import('../CheckDialog');
const { MoveHost } = await import('../MoveHost');

const MAC = 'http://127.0.0.1:0';
const accepted = offerOf({ status: 'accepted', decidedAt: 'then' });
const blocked = (by: string, over: object = {}) =>
  ({ state: 'blocked', by, code: null, message: '', ...over }) as HandoffPrepared;
const composer = () => screen.queryByRole('textbox', { name: 'Message' });
const banner = () => screen.getByTestId('offer-banner');
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function start(prepared: HandoffPrepared, offer = accepted, routes: Routes = {}) {
  const cloud = fakeCloud([offer]);
  const mac = senderWorker(MAC, offer);
  mac.state.prepared = prepared;
  const network = await signIn(cloud, { ...mac.routes, ...routes });
  show(
    <>
      <MoveHost />
      <MoveAwareComposer variant="main" readOnly={false} />
    </>,
  );
  await pass(0);
  const to = (path: string) => network.calls.filter((call) => call.key.endsWith(path));
  return { cloud, mac, to };
}

it('prepares the chat before Cloud hears that it is ready, and sends it after that', async () => {
  const { cloud, to } = await start({ state: 'ready' }, offerOf());
  expect(cloud.log).toEqual(['cloud POST source']);
  expect(composer()).toBeVisible();
  cloud.state.acceptsAt = 'then';
  cloud.state.waiting = [grantOf(accepted, 'olivia-key')];
  cloud.log.length = 0;
  await pass(5000);
  const steps = ['cloud POST source', 'worker prepare', 'cloud POST source', 'worker serve'];
  expect(cloud.log).toEqual(steps);
  expect(to('/offer/prepare')[0]!.body).toEqual({ offerId: 'o1' });
});

it('takes no messages while the chat is on its way, until it is taken back', async () => {
  const { cloud, to } = await start({ state: 'ready' });
  expect(banner()).toHaveTextContent(
    'Olivia accepted and still has to finish taking the session over. To go on here, take it back.',
  );
  expect(composer()).toBeNull();
  press('Take back');
  await waitFor(() => expect(composer()).toBeVisible());
  expect(cloud.state.offers[0]!.status).toBe('withdrawn');
  expect(to('/offer/release')[0]!.body).toEqual({ offerId: 'o1' });
});

it('waits for the agent, and asks again until it is done', async () => {
  const { cloud, mac, to } = await start(blocked('busy', { message: 'working' }));
  expect(banner()).toHaveTextContent('Olivia accepted. The session goes over once the agent is done.');
  expect(composer()).toBeVisible();
  expect(cloud.state.source).toBe('busy');
  expect(to('/offer/serve')).toEqual([]);
  mac.state.prepared = { state: 'ready' };
  await pass(5000);
  expect(composer()).toBeNull();
  expect(cloud.state.source).toBe('ready');
});

it('says what can’t be sent, tells Cloud only the kind, and tries again on request', async () => {
  const link = blocked('files', { code: 'move_symlink', message: 'Unsupported entry src/link' });
  const { cloud, mac } = await start(link);
  expect(banner()).toHaveTextContent(/can’t go yet\. A symbolic link changed\. Changed links can’t be handed off\./);
  expect(cloud.state.source).toBe('files');
  expect(JSON.stringify(cloud.calls)).not.toContain('src/link');
  expect(composer()).toBeVisible();
  mac.state.prepared = { state: 'ready' };
  press('Try again');
  await waitFor(() => expect(composer()).toBeNull());
});

const unseen = unseenOf({
  secrets: { total: 1, items: ['api/.env.local'] },
  excluded: { total: 1, items: ['notes/plan.md'] },
  losses: ['scheduled'],
});
const newReview = { ...reviewOf(), advert: { objectFormat: 'sha1', tips: ['remote-tip'] }, unseen };

async function openCheck() {
  const started = await start(blocked('review', { unseen }), accepted, {
    'POST /api/chats/c1/move/offer-review': newReview,
  });
  expect(banner()).toHaveTextContent('Olivia accepted, but something new in the session needs your OK before it goes.');
  press('Check…');
  await screen.findByTestId('hand-off-unseen');
  return started;
}

it('lets the sender confirm what they had not seen, and sends exactly that', async () => {
  const { cloud, mac, to } = await openCheck();
  const news = screen.getByTestId('hand-off-unseen');
  expect(news).toHaveTextContent('notes/plan.md stayed here before');
  expect(news).toHaveTextContent('api/.env.local can hold passwords or keys');
  expect(news).toHaveTextContent('The agent scheduled work, which stops when the session moves.');
  expect(cloud.state.source).toBe('review');
  mac.state.prepared = { state: 'ready' };
  press('Hand off to Olivia');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(to('/offer/prepare').pop()!.body).toEqual({
    offerId: 'o1',
    check: { advert: newReview.advert, updatedAt: 't1', fingerprint: FINGERPRINT },
  });
  expect(composer()).toBeNull();
});

it('shows the chat again when it changed while the sender looked', async () => {
  await openCheck();
  press('Hand off to Olivia');
  expect(await screen.findByText('The session changed while you looked')).toBeVisible();
  expect(screen.getByTestId('hand-off-unseen')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Hand off to Olivia' })).toBeEnabled();
});
