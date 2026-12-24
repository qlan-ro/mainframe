/** The menus of the hand-off dialog: which workers can be picked, and how their projects read. */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { markOffline, recordWorker, useWorkerSessions } from '../../sessions/runtime/worker-sessions';
import type { HandOffRequest } from '../hand-off-request';
import { fakeCloud } from './fake-cloud';
import { type Routes } from './hand-off-fixtures';
import { show, signIn } from './hand-off-harness';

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
  await waitFor(() => expect(field('Project on Studio')).toBeEnabled());
  openList('Project on Studio');
  const row = within(await screen.findByTestId('hand-off-project-p9'));
  expect(row.getByText('Storefront redesign')).toBeVisible();
  expect(row.getByText('…/north/storefront-redesign')).toHaveAttribute('title', path);
});

it('says when the agent’s suggestion is not available and selects nothing', async () => {
  await open({}, { requestId: 'r', target: { kind: 'worker', name: 'Old laptop' }, nextStep: null });
  expect(await screen.findByText(/The agent suggested Old laptop, which isn’t available/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Review' })).toBeDisabled();
});
