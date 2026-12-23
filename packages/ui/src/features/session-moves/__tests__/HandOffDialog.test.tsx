import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MoveReview } from '@qlan-ro/mainframe-client-core/api/session-moves';
import type { HandOffRequest } from '../hand-off-request';
import { fakeCloud, partial, Refusal, reviewOf, source, tooLarge, withEnv, type Routes } from './hand-off-fixtures';
import { show, signIn } from './hand-off-harness';

const fake = vi.hoisted(() => ({ read: vi.fn(), opened: vi.fn(), change: vi.fn() }));
vi.mock('../use-source-session', () => ({ useSourceSession: () => fake.read }));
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
const request: HandOffRequest = { chatId: 'c1', localId: 'p1', title: source.title, adapterId: 'claude' };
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
  'POST /api/chats/c1/move/offer-review': r,
});

/** The project isn't bound yet, so an ordinary worker hand-off has to name it. */
const bound = () =>
  localStorage.setItem(
    'mf:worker-bindings',
    JSON.stringify({ [JSON.stringify(['local', 'p1', 'studio'])]: 'dest-north' }),
  );
async function openWorker(req: HandOffRequest, routes: Routes = {}) {
  const worker = await signIn(fakeCloud(), routes);
  bound();
  show(<HandOffDialog request={req} close={close} />);
  return worker;
}

beforeEach(() => {
  fake.read.mockReturnValue(source);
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

it('hands off to a worker with the branch and the agent’s next step, and settles the suggestion', async () => {
  const decided = vi.fn(() => ({}));
  const worker = await openWorker(suggestion('worker', 'studio SERVER', 'Run the full test suite.'), {
    'POST /api/chats/c1/move-requests/req_1': decided,
  });
  expect(await review()).toHaveTextContent('Run the full test suite.');
  press('Hand off to Studio server');
  await waitFor(() => expect(close).toHaveBeenCalled());
  const staged = worker.calls.find((call) => call.key.endsWith('/stage'))!.body;
  expect(staged).toMatchObject({
    branch: 'fix/checkout-total',
    nextStep: 'Run the full test suite.',
    rows: source.rows,
  });
  expect(decided).toHaveBeenCalledWith({ status: 'accepted' });
});

it('clones a missing project on the worker before it reviews', async () => {
  const worker = await signIn(fakeCloud(), { 'GET /api/projects': [] });
  show(<HandOffDialog request={suggestion('worker', 'Studio server')} close={close} />);
  expect(
    await screen.findByText(/clones the repository there first, with the Git sign-in on Studio server/),
  ).toBeVisible();
  await review();
  const keys = worker.calls.map((call) => call.key);
  expect(keys.indexOf('POST /api/projects/continuation-clone')).toBeGreaterThan(-1);
  expect(keys.indexOf('POST /api/projects/continuation-clone')).toBeLessThan(
    keys.indexOf('POST /api/chats/c1/move/review'),
  );
});

it('sends a person an offer and moves nothing yet', async () => {
  const { worker, cloud } = await open(suggestion('member', 'Olivia'));
  expect(await screen.findByText(/Olivia has to accept/)).toBeVisible();
  await review();
  expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
    /Olivia gets the whole conversation.*When they accept, the original becomes read-only and any sharing stops/,
  );
  press('Hand off to Olivia');
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(cloud.state.offers).toMatchObject([{ recipientId: 'm-olivia', title: source.title, status: 'pending' }]);
  expect(worker.calls.filter((call) => /export|stage|commit/.test(call.key))).toEqual([]);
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

it.each([
  ['an environment file', withEnv, 'api/.env.local would go along'],
  ['files the worker only counted', partial, 'Not every file is listed'],
])('warns about %s and still allows it', async (_, reviewed, warning) => {
  await open(suggestion('member', 'Olivia'), reviewRoutes(reviewed));
  await review();
  expect(screen.getByTestId('hand-off-secrets')).toHaveTextContent(warning);
  expect(screen.getByRole('button', { name: 'Hand off to Olivia' })).toBeEnabled();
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
  const worker = await openWorker(suggestion('worker', 'Studio server'));
  await review();
  fake.read.mockReturnValue({ ...source, rows: [...source.rows, { role: 'user', text: 'Wait', complete: true }] });
  press('Hand off to Studio server');
  expect(await screen.findByRole('alert')).toHaveTextContent('The chat changed after the review.');
  expect(worker.calls.some((call) => call.key.endsWith('/commit'))).toBe(false);
});

it('has something to review even with no Git changes', async () => {
  const none = { total: 0, items: [] };
  const clean = reviewOf({ commits: none, staged: none, unstaged: none, ignored: none });
  await open(suggestion('member', 'Olivia'), reviewRoutes(clean));
  expect(await review()).toHaveTextContent('no Git changes to copy');
});
