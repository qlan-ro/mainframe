/** The menus of the hand-off dialog: which workers can be picked, and how their projects read. */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { markOffline, recordWorker, useWorkerSessions } from '../../sessions/runtime/worker-sessions';
import type { HandOffRequest } from '../hand-off-request';
import { fakeCloud } from './fake-cloud';
import { FINGERPRINT, reviewOf, type Routes } from './hand-off-fixtures';
import { ready, show, signIn } from './hand-off-harness';

const paired = vi.hoisted(() => [
  { id: 'studio', label: 'Studio' },
  { id: 'den', label: 'Den' },
]);
vi.mock('../../daemon/active-daemon-context', () => ({ useDaemonSwitch: () => vi.fn() }));
vi.mock('../../project-workers/use-workspaces', () => ({ useGranted: () => undefined }));
vi.mock('../../daemon/use-daemon-registry', () => ({
  useRemoteDaemons: () => paired,
  peekRemoteDaemons: () => paired,
  daemonTarget: async (id: string) => ({ id, kind: 'remote', label: id, baseUrl: 'http://studio', token: 't' }),
}));

const { HandOffDialog } = await import('../MoveDialog');
const answered = { items: [], projects: [], bots: {}, unread: [] };

beforeEach(() => {
  // jsdom has no layout; Radix's select asks for these when it opens.
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.scrollIntoView = () => undefined;
  useWorkerSessions.setState({ workers: {} });
});
afterEach(() => vi.unstubAllGlobals());

const field = (name: string) => screen.getByRole('combobox', { name });
const openList = (name: string) => fireEvent.keyDown(field(name), { key: 'Enter' });

const request: HandOffRequest = { chatId: 'c1', localId: 'p1', title: 'Cart', adapterId: 'claude' };

async function open(routes: Routes = {}, suggestion?: HandOffRequest['suggestion']) {
  await signIn(fakeCloud(), routes);
  show(<HandOffDialog request={{ ...request, suggestion }} close={vi.fn()} />);
}

it('marks a worker that doesn’t answer and doesn’t let it be chosen, until it is back', async () => {
  recordWorker('den', answered);
  markOffline('den');
  await open();
  openList('Hand off to');
  const den = await screen.findByTestId('hand-off-to-worker:den');
  expect(den).toHaveTextContent('DenOffline');
  expect(den).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByTestId('hand-off-to-worker:studio')).not.toHaveAttribute('aria-disabled');
  act(() => recordWorker('den', answered));
  expect(den).toHaveTextContent(/^Den$/);
  expect(den).not.toHaveAttribute('aria-disabled');
});

it('shows a project’s whole name and the end of its path', async () => {
  const path = '/home/someone/work/clients/north/storefront-redesign';
  await open({ 'GET /api/projects': [{ id: 'p9', name: 'Storefront redesign', path }] });
  openList('Hand off to');
  fireEvent.click(await screen.findByTestId('hand-off-to-worker:studio'));
  await waitFor(() => expect(field('Project')).toBeEnabled());
  openList('Project');
  const row = within(await screen.findByTestId('hand-off-project-p9'));
  expect(row.getByText('Storefront redesign')).toBeVisible();
  const folder = row.getByText('…/north/storefront-redesign');
  fireEvent.pointerMove(folder, { pointerType: 'mouse' });
  expect(await screen.findByRole('tooltip')).toHaveTextContent(path);
});

it('says when the agent’s suggestion is not available and selects nothing', async () => {
  await open({}, { requestId: 'r', target: { kind: 'worker', name: 'Old laptop' }, nextStep: null });
  expect(await screen.findByText(/The agent suggested Old laptop, which isn’t available/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Hand off' })).toHaveAccessibleDescription(
    'Choose a worker or a person first',
  );
});

const bindTo = (workerId: string, projectId: string) => {
  const bindings = JSON.parse(localStorage.getItem('mf:worker-bindings') ?? '{}') as Record<string, string>;
  bindings[JSON.stringify(['local', 'p1', workerId])] = projectId;
  localStorage.setItem('mf:worker-bindings', JSON.stringify(bindings));
};
const HAND_OFF = 'Hand off to Studio';

/** Opens on a worker whose project and provider are known already. */
async function openSettled(routes: Routes = {}) {
  const worker = await signIn(fakeCloud(), {
    'GET /api/projects/other/continuations': { objectFormat: 'sha1', tips: ['other'] },
    'GET /api/projects': ['dest-north', 'other'].map((id) => ({ id, name: id, path: '/srv/' + id })),
    ...routes,
  });
  bindTo('studio', 'dest-north');
  localStorage.setItem('mf:hand-off-workers', JSON.stringify(['studio']));
  show(<HandOffDialog request={request} close={vi.fn()} />);
  return worker;
}

it('opens on the worker used last with one sentence, and shows the boxes on Change', async () => {
  await openSettled();
  await ready('Studio');
  expect(field('Hand off to')).toHaveTextContent('Studio');
  expect(screen.getByTestId('hand-off-landing')).toHaveTextContent(
    /^Continues in dest-north with Claude, on the account signed in on Studio\./,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Change project or provider' }));
  await waitFor(() => expect(field('Project')).toHaveFocus());
  expect(field('Provider')).toHaveTextContent('Claude');
});

it('asks which worker when several could take the chat and none was used before', async () => {
  await open();
  expect(field('Hand off to')).toHaveTextContent('Choose a worker or a person');
  expect(screen.getByRole('button', { name: 'Hand off' })).toHaveAccessibleDescription(
    'Choose a worker or a person first',
  );
});

it('sends what was checked last, however late an earlier check answers', async () => {
  let answerLate = (_: unknown) => {};
  const late = new Promise((resolve) => (answerLate = resolve));
  const reviews: unknown[] = [];
  const worker = await openSettled({
    'PUT /api/projects/other/continuations/*/bundle': { moveId: 'm', fingerprint: FINGERPRINT, bytes: 5 },
    'POST /api/chats/c1/move/review': (body: unknown) => {
      reviews.push(body);
      return reviews.length === 1 ? late : reviewOf({ branch: 'second' });
    },
  });
  await waitFor(() => expect(reviews).toHaveLength(1));
  expect(screen.getByRole('button', { name: HAND_OFF })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Change project or provider' }));
  openList('Project');
  fireEvent.click(await screen.findByTestId('hand-off-project-other'));
  await ready('Studio');
  await act(async () => answerLate(reviewOf({ branch: 'first' })));
  expect(screen.getByTestId('hand-off-contents')).toHaveTextContent('Branch second');
  fireEvent.click(screen.getByRole('button', { name: HAND_OFF }));
  await waitFor(() => expect(worker.calls.filter(({ key }) => key.endsWith('/stage'))).toHaveLength(1));
  const staged = worker.calls.find(({ key }) => key.endsWith('/stage'))!;
  expect(staged.key).toBe('POST /api/projects/other/continuations/stage');
  expect(staged.body).toMatchObject({ branch: 'second' });
});
