import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MoveReview } from '@qlan-ro/mainframe-client-core/api/session-moves';
import type { HandOffRequest } from '../hand-off-request';
import {
  BUNDLE,
  conversation,
  fakeCloud,
  FINGERPRINT,
  offerOf,
  Refusal,
  reviewOf,
  SOURCE_ID,
  tooLarge,
  withEnv,
  WORKER_ID,
  type Routes,
} from './hand-off-fixtures';
import { show, signIn } from './hand-off-harness';

const fake = vi.hoisted(() => ({ opened: vi.fn(), change: vi.fn() }));
vi.mock('@/lib/session-nav', () => ({ openSessionOn: fake.opened }));
vi.mock('../../daemon/active-daemon-context', () => ({ useDaemonSwitch: () => fake.change }));
vi.mock('../../project-workers/use-workspaces', () => ({ useGranted: () => undefined }));
vi.mock('../../daemon/use-daemon-registry', () => ({
  useRemoteDaemons: () => [{ id: 'studio', label: 'Studio server' }],
  peekRemoteDaemons: () => [{ id: 'studio', label: 'Studio server' }],
  daemonTarget: async (id: string) => ({ id, kind: 'remote', label: id, baseUrl: 'http://studio', token: 't' }),
}));

const { HandOffDialog } = await import('../MoveDialog');
const close = vi.fn();
const request: HandOffRequest = { chatId: 'c1', localId: 'p1', title: conversation.title, adapterId: 'claude' };
const suggestion = (kind: 'worker' | 'member', name: string, nextStep: string | null = null) => ({
  ...request,
  suggestion: { requestId: 'req_1', target: { kind, name }, nextStep },
});

/** Opens the dialog as the agent's suggestion would, which stands in for picking from the native-like select. */
async function open(req: HandOffRequest, routes: Routes = {}, cloud = fakeCloud()) {
  const worker = await signIn(cloud, routes);
  show(<HandOffDialog request={req} close={close} />);
  return { worker, cloud };
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const review = async () => {
  await waitFor(() => expect(screen.getByRole('button', { name: 'Review' })).toBeEnabled());
  press('Review');
  return screen.findByTestId('hand-off-review-body');
};
const reviewRoutes = (r: MoveReview): Routes => ({
  'POST /api/chats/c1/move/review': r,
  'POST /api/chats/c1/move/offer-review': { ...r, advert: { objectFormat: 'sha1', tips: [] } },
});

const offerRoutes: Routes = {
  'POST /api/chats/c1/move/offer': { sourceId: SOURCE_ID, offerId: null },
  'POST /api/chats/c1/move/offer/sent': (body: { offerId: string }) => ({ sourceId: SOURCE_ID, ...body }),
  'POST /api/chats/c1/move/offer/release': true,
};

/** The project isn't bound yet, so an ordinary worker hand-off has to name it. */
const bind = (from = ['local', 'p1', 'studio'], to = 'dest-north') =>
  localStorage.setItem('mf:worker-bindings', JSON.stringify({ [JSON.stringify(from)]: to }));
async function openWorker(req: HandOffRequest, routes: Routes = {}) {
  const worker = await signIn(fakeCloud(), routes);
  bind();
  show(<HandOffDialog request={req} close={close} />);
  return worker;
}

beforeEach(() => {
  fake.change.mockResolvedValue(undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('names everything that travels and what stays before it hands off to a worker', async () => {
  await openWorker(suggestion('worker', 'Studio server'));
  const body = within(await review());
  expect(body.getByText(/Conversation · 2 messages/)).toBeVisible();
  const lists: [string, string][] = [
    ['Unpushed commits · 1', 'Apply the discount before tax'],
    ['Staged · 1', 'src/cart/total.ts'],
    ['Uncommitted edits · 1', 'src/cart/total.test.ts'],
    ['New files · 1', 'src/cart/discount.ts'],
    ['Stays here: files Git ignores · 2', '.env'],
  ];
  for (const [heading, item] of lists)
    expect(body.getByRole('heading', { name: heading }).parentElement).toHaveTextContent(item);
});

it('names the scheduled work that stops when the chat moves', async () => {
  const scheduled = { ...reviewOf(), scheduled: ['Watch the queue'] };
  await openWorker(suggestion('worker', 'Studio server'), { 'POST /api/chats/c1/move/review': scheduled });
  const body = within(await review());
  const heading = body.getByRole('heading', { name: 'Stops when the chat moves: scheduled work · 1' });
  expect(heading.parentElement).toHaveTextContent('Watch the queue');
});

it('hands off to a worker with the branch and the agent’s next step, and settles the suggestion', async () => {
  const worker = await openWorker(suggestion('worker', 'studio SERVER', 'Run the full test suite.'), {
    'POST /api/chats/c1/move/requests/req_1/accept': {},
  });
  expect(await review()).toHaveTextContent('Run the full test suite.');
  press('Hand off to Studio server');
  await waitFor(() => expect(close).toHaveBeenCalled());
  const staged = worker.calls.find((call) => call.key.endsWith('/stage'))!.body;
  expect(staged).toMatchObject({
    branch: 'fix/checkout-total',
    nextStep: 'Run the full test suite.',
    rows: conversation.rows,
  });
  const uploaded = worker.calls.find((call) => call.key.startsWith('PUT'))!;
  expect(uploaded.body).toBe(BUNDLE);
  const { moveId } = staged as { moveId: string };
  expect(uploaded.key).toContain(`/dest-north/continuations/${moveId}/bundle`);
  expect(worker.calls.find((call) => call.key.endsWith('/accept'))!.body).toEqual({ moveId });
});

it('connects again to a worker that was offline', async () => {
  let offline = true;
  await openWorker(suggestion('worker', 'Studio server'), {
    'GET /api/projects/continuation-worker-id': () => (offline ? new TypeError('Failed to fetch') : { id: WORKER_ID }),
  });
  expect(await screen.findByRole('alert')).toHaveTextContent('Studio server is offline or unreachable.');
  expect(screen.queryByText(/Connecting to/)).toBeNull();
  offline = false;
  press('Try again');
  await review();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('starts on the project a chat came from when it goes back', async () => {
  await signIn(fakeCloud());
  bind(['studio', 'dest-north', 'local'], 'p1');
  show(<HandOffDialog request={suggestion('worker', 'Studio server')} close={close} />);
  await review();
});

it('says it couldn’t connect when the original worker is gone too', async () => {
  await openWorker(suggestion('worker', 'Studio server'), {
    'POST /api/chats/c1/move/commit': new TypeError('Failed to fetch'),
    'GET /api/chats/c1/move': new TypeError('Failed to fetch'),
    'POST /api/chats/c1/move/resolve': new TypeError('Failed to fetch'),
  });
  await review();
  press('Hand off to Studio server');
  fireEvent.click(await screen.findByRole('button', { name: 'Check again' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/Couldn’t connect.*this chat’s worker is running/);
});

it('opens the chat when the reply to the commit is lost', async () => {
  let committed: unknown = null;
  const worker = await openWorker(suggestion('worker', 'Studio server'), {
    'POST /api/chats/c1/move/commit': (body: { link: unknown }) => {
      committed = body.link;
      return new TypeError('Failed to fetch');
    },
    'GET /api/chats/c1/move': () => committed,
  });
  await review();
  press('Hand off to Studio server');
  await waitFor(() => expect(fake.opened).toHaveBeenCalledWith(expect.anything(), 'dest-chat'));
  expect(worker.calls.some((call) => call.key.endsWith('/discard'))).toBe(false);
});

it('sends a person an offer and moves nothing yet', async () => {
  const { worker, cloud } = await open(suggestion('member', 'Olivia'), {
    ...offerRoutes,
    'POST /api/chats/c1/move/requests/req_1/accept': {},
  });
  expect(await screen.findByText(/Olivia has to accept/)).toBeVisible();
  await review();
  expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
    /Olivia gets the whole conversation.*Once they take over, the original becomes read-only and any sharing stops/,
  );
  press('Hand off to Olivia');
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(cloud.state.offers).toMatchObject([{ recipientId: 'm-olivia', title: conversation.title, status: 'pending' }]);
  expect(worker.calls.filter((call) => /export|stage|commit/.test(call.key))).toEqual([]);
  const sent = (path: string) => worker.calls.find((call) => call.key.endsWith(path))?.body;
  expect(sent('/move/offer')).toEqual({
    check: { advert: { objectFormat: 'sha1', tips: ['remote-tip'] }, fingerprint: FINGERPRINT, updatedAt: 't1' },
    projectId: 'cloud-north',
    ownerId: 'm-ana',
    recipientId: 'm-olivia',
  });
  expect(sent('/offer/sent')).toEqual({ offerId: 'o1' });
  expect(sent('/accept')).toEqual({ moveId: 'o1' });
});

it('lets the worker drop the files when Cloud refuses the offer', async () => {
  const cloud = fakeCloud();
  const { worker } = await open(suggestion('member', 'Olivia'), offerRoutes, cloud);
  await review();
  cloud.state.refuseCreate = true;
  press('Hand off to Olivia');
  expect(await screen.findByRole('alert')).toHaveTextContent('This chat is already offered.');
  expect(worker.calls.find((call) => call.key.endsWith('/offer/release'))!.body).toEqual({ offerId: null });
  expect(close).not.toHaveBeenCalled();
});

it.each([
  ['lets go of', 'declined', [{ offerId: 'o1' }]],
  ['keeps', 'pending', []],
] as const)('%s the files of an earlier offer that is %s', async (_, status, released) => {
  const earlier = { chatId: 'c1', projectId: 'cloud-north', recipientId: 'm-noah', sourceId: SOURCE_ID, offerId: 'o1' };
  const { worker } = await open(
    suggestion('member', 'Olivia'),
    {
      ...offerRoutes,
      'GET /api/projects/handoffs': { publicKey: 'k', outgoing: [earlier], incoming: [] },
    },
    fakeCloud([offerOf({ recipientId: 'm-noah', status })]),
  );
  await review();
  press('Hand off to Olivia');
  await waitFor(() => expect(close).toHaveBeenCalled());
  const releases = worker.calls.filter((call) => call.key.endsWith('/offer/release'));
  expect(releases.map((call) => call.body)).toEqual(released);
});

it('offers a chat again after the project of its earlier offer was lost', async () => {
  const lost = { chatId: 'c1', projectId: 'cloud-lost', recipientId: 'm-noah', sourceId: SOURCE_ID, offerId: 'lost' };
  const cloud = fakeCloud();
  cloud.state.unlisted = [offerOf({ id: 'lost', projectId: 'cloud-lost', status: 'withdrawn' })];
  const { worker } = await open(
    suggestion('member', 'Olivia'),
    { ...offerRoutes, 'GET /api/projects/handoffs': { publicKey: 'k', outgoing: [lost], incoming: [] } },
    cloud,
  );
  await review();
  press('Hand off to Olivia');
  await waitFor(() => expect(close).toHaveBeenCalled());
  const releases = worker.calls.filter((call) => call.key.endsWith('/offer/release'));
  expect(releases.map((call) => call.body)).toEqual([{ offerId: 'lost' }]);
});

it.each([
  ['worker', 'Studio server'],
  ['member', 'Olivia'],
] as const)('refuses more than 50 MB before the last step, to a %s', async (kind, name) => {
  await openWorker(suggestion(kind, name), reviewRoutes(tooLarge));
  await review();
  expect(screen.getByRole('alert')).toHaveTextContent(/73 MB.*The limit is 50 MB\. Commit and push the branch/);
  expect(screen.getByRole('button', { name: `Hand off to ${name}` })).toBeDisabled();
});

it('warns about a secret and still allows it', async () => {
  await open(suggestion('member', 'Olivia'), reviewRoutes(withEnv));
  await review();
  expect(screen.getByTestId('hand-off-secrets')).toHaveTextContent('api/.env.local would go along');
  expect(screen.getByTestId('hand-off-secrets')).toHaveTextContent('Add it to .gitignore to keep it here');
  expect(screen.getByRole('button', { name: 'Hand off to Olivia' })).toBeEnabled();
});

it('warns about a secret in a commit, where .gitignore doesn’t help', async () => {
  await open(suggestion('member', 'Olivia'), reviewRoutes(reviewOf({ secrets: { total: 1, items: ['api/.env'] } })));
  await review();
  expect(screen.getByTestId('hand-off-secrets')).toHaveTextContent(
    /api\/\.env would go along.*\.gitignore doesn’t help/,
  );
});

it('explains a refusal from the worker and keeps the choice', async () => {
  const lfs = new Refusal(409, 'paths with a Git filter are not moved', 'move_lfs');
  await openWorker(suggestion('worker', 'Studio server'), { 'POST /api/chats/c1/move/review': lfs });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Review' })).toBeEnabled());
  press('Review');
  expect(await screen.findByRole('alert')).toHaveTextContent('This project uses Git LFS');
  expect(screen.getByRole('combobox', { name: 'Hand off to' })).toHaveTextContent('Studio server');
});

it('says when the agent’s suggestion is not available and selects nothing', async () => {
  await open(suggestion('worker', 'Old laptop'));
  expect(await screen.findByText(/The agent suggested Old laptop, which isn’t available/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
});

it('keeps the chat when it changes after the review', async () => {
  const changed = new Refusal(409, 'The source changed since review');
  const worker = await openWorker(suggestion('worker', 'Studio server'), {
    'POST /api/chats/c1/move/export-stream': changed,
  });
  await review();
  press('Hand off to Studio server');
  expect(await screen.findByRole('alert')).toHaveTextContent('The source changed since review');
  expect(worker.calls.some((call) => /bundle|stage|commit/.test(call.key))).toBe(false);
});

it('has something to review even with no Git changes', async () => {
  const none = { total: 0, items: [] };
  const clean = reviewOf({ commits: none, staged: none, unstaged: none, ignored: none });
  await open(suggestion('member', 'Olivia'), reviewRoutes(clean));
  expect(await review()).toHaveTextContent('no Git changes to copy');
});
