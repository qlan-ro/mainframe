import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import type { AgentOutboxEntry, TaskStatus } from '@qlan-ro/mainframe-types';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { resetSessionListLoadState, useSessionListLoadState } from '@/features/sessions/runtime/list-load-state';
import { ApiRequestError } from '@/lib/api/http';
import { Toaster } from '@/components/ui/sonner';
import { mfToast } from '@/lib/toast';
import { useSettingsStore } from '@/store/settings';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { delegatedStopKey, resetStops, useStop } from '@/features/session-panel/use-stop';
import { useRequestToastPreferences as preferences } from '@/features/request-toasts/request-toast-preferences';
import { shownToast } from '@/__tests__/shown-toast';
import { TaskResultToasts } from '../TaskResultToasts';

const f = vi.hoisted(() => ({ requestEmpty: vi.fn(), loading: false, items: [] as SessionItem[] }));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (state: { threads: { isLoading: boolean } }) => unknown) =>
    select({ threads: { isLoading: f.loading } }),
}));
vi.mock('../use-session-items', () => ({ useSessionItems: () => f.items }));
vi.mock('@/lib/api/http', async (original) => ({
  ...(await original<typeof import('@/lib/api/http')>()),
  apiBase: () => '',
  requestEmpty: f.requestEmpty,
}));

const child = (id: string, title: string, status: TaskStatus, hidden = false) => ({
  id,
  remoteId: id,
  title,
  custom: {
    parentChatId: 'parent',
    delegation: { taskId: `t-${id}`, role: 'review', status },
    hiddenAutomationChat: hidden,
  },
});
function list(status: TaskStatus, agentOutbox: AgentOutboxEntry[] = []) {
  f.items = [
    { id: 'parent', remoteId: 'parent', custom: { agentOutbox } },
    child('child', 'Review filters', status),
    child('earlier', 'Audit the store', 'completed'),
    child('hidden', 'Run an automation', status, true),
  ] as SessionItem[];
}
const stalled: AgentOutboxEntry = {
  entryId: 'held',
  fromChatId: 'child',
  preview: 'Check the filter menu',
  systemOriginated: true,
  delivery: 'stalled',
};

const originalDaemon = getActiveDaemon();
function connect(id: string) {
  setActiveDaemon({ ...originalDaemon, id });
  resetSessionListLoadState();
  useSessionListLoadState.getState().markLoaded();
}

let port = 43100;
beforeEach(() => {
  port++;
  f.loading = false;
  connect(originalDaemon.id);
  preferences.setState(preferences.getInitialState());
  useSettingsStore.getState().loadGeneral({});
});
afterEach(() => {
  cleanup();
  setActiveDaemon(originalDaemon);
  toast.dismiss();
  resetStops();
  preferences.persist.clearStorage();
});
const app = (at: number | null = port) => (
  <>
    <Toaster />
    {at !== null && <TaskResultToasts key={at} port={at} />}
  </>
);

it('shows only new visible results once across remounts with Session finished off', async () => {
  useSettingsStore.getState().patchGeneral({ notifications: { chat: { taskComplete: false } } });
  list('running');
  const view = render(app());
  view.rerender(app(null));
  list('failed');
  view.rerender(app());
  await waitFor(() => expect(screen.getByText('Failed')).toBeVisible());
  expect(screen.getByRole('button', { name: 'Open session' })).toBeVisible();
  view.rerender(app(null));
  view.rerender(app());
  expect(screen.getAllByText('Review filters')).toHaveLength(1);
  expect(screen.queryByText(/Run an automation|Audit the store/)).toBeNull();
});

it('stays quiet about a task that ended well', async () => {
  list('running');
  const view = render(app());
  list('completed');
  view.rerender(app());
  await expectOnlyFreshResult(view);
});

it.each([
  ['stops it', undefined, 'Stopped “Review filters”', 0],
  ['fails to stop it, and it ends elsewhere', new Error('Timed out'), 'Couldn’t stop “Review filters”', 1],
])('says once how a task ended when the person %s', async (_what, failure, said, results) => {
  list('running');
  const view = render(app());
  const request = failure ? () => Promise.reject(failure) : () => Promise.resolve();
  const stop = renderHook(() => useStop('Review filters', request, delegatedStopKey('parent', 't-child')));
  await act(async () => stop.result.current.onStop?.());
  list('cancelled');
  view.rerender(app());
  expect(await screen.findByText(said)).toBeInTheDocument();
  expect(screen.queryAllByText('Stopped')).toHaveLength(results);
});

it.each([
  ['failed', 'Failed'],
  ['cancelled', 'Stopped'],
  ['interrupted', 'Stopped'],
] as const)('skips muted %s results across refresh and remount, then shows a new result', async (status, label) => {
  list('running');
  const view = render(app());
  act(() => preferences.setState({ delegatedChatResults: false }));
  list(status);
  view.rerender(app());
  act(() => preferences.setState({ delegatedChatResults: true }));
  view.rerender(app(null));
  list(status);
  view.rerender(app());
  await expectOnlyFreshResult(view, status);
  expect(screen.getAllByText(label)).toHaveLength(1);
  act(() => preferences.setState({ delegatedChatResults: false }));
  expect(screen.getByText('New review')).toBeVisible();
});

async function expectOnlyFreshResult(view: ReturnType<typeof render>, status: TaskStatus = 'failed') {
  f.items = [...f.items, child('fresh', 'New review', status)] as SessionItem[];
  view.rerender(app());
  await waitFor(() => expect(screen.getByText('New review')).toBeVisible());
  expect(screen.queryAllByText(/Review filters|Audit the store/)).toHaveLength(0);
}

it.each([
  { scenario: 'no list succeeded', loaded: false },
  { scenario: 'a superseded list succeeded', loaded: true },
])('treats the first successful list after a failed startup as history when $scenario', async ({ loaded }) => {
  resetSessionListLoadState();
  if (loaded) useSessionListLoadState.getState().markLoaded();
  useSessionListLoadState.getState().setFailed(true);
  f.items = [];
  const view = render(app());
  f.loading = true;
  view.rerender(app());
  act(() => {
    useSessionListLoadState.getState().setFailed(false);
    useSessionListLoadState.getState().markLoaded();
  });
  list('completed');
  f.loading = false;
  view.rerender(app());
  await expectOnlyFreshResult(view);
});

it('keeps the active delivery warning and shows live results during a failed refresh', async () => {
  list('completed', [stalled]);
  const view = render(app());
  const retry = await screen.findByRole('button', { name: 'Retry delivery' });
  act(() => useSessionListLoadState.getState().setFailed(true));
  await expectOnlyFreshResult(view);
  act(() => useSessionListLoadState.getState().setFailed(false));
  expect(screen.getByRole('button', { name: 'Retry delivery' })).toBe(retry);
});

it('skips results completed while away when returning to a daemon on the same port', async () => {
  preferences.setState({ delegatedChatResults: false });
  list('running');
  const view = render(app());
  view.rerender(app(null));
  connect('other');
  list('running');
  view.rerender(app());
  act(() => preferences.setState({ delegatedChatResults: true }));
  view.rerender(app(null));
  connect(originalDaemon.id);
  list('completed');
  view.rerender(app());
  await expectOnlyFreshResult(view);
});

it('never replays a muted result when its parent joins the list later', async () => {
  preferences.setState({ delegatedChatResults: false });
  list('running');
  const view = render(app());
  list('completed');
  f.items = f.items.filter((item) => item.remoteId !== 'parent');
  view.rerender(app());
  act(() => preferences.setState({ delegatedChatResults: true }));
  list('completed');
  view.rerender(app());
  await expectOnlyFreshResult(view);
});

it('shows a simultaneous stall instead of a result and stays quiet after delivery', async () => {
  list('running');
  const view = render(app());
  list('completed', [stalled]);
  view.rerender(app());
  await waitFor(() => expect(screen.getByText('Done · Delivery stalled')).toBeVisible());
  expect(screen.queryByText('Review filters')).toBeNull();
  list('completed');
  view.rerender(app());
  await waitFor(() => expect(screen.queryByText('Done · Delivery stalled')).toBeNull());
  expect(screen.queryByText('Review filters')).toBeNull();
});

it('offers to retry a stalled result, and once dismissed stays quiet until it stalls again', async () => {
  const request = vi.spyOn(mfToast, 'request');
  preferences.setState({ delegatedChatResults: false, worktreeOffers: false });
  list('running');
  const view = render(app());
  list('completed');
  view.rerender(app());
  list('completed', [stalled]);
  view.rerender(app());
  const first = await shownToast('Done · Delivery stalled');
  f.requestEmpty.mockRejectedValueOnce(new ApiRequestError('Still queued', [], 409));
  await userEvent.click(screen.getByRole('button', { name: 'Retry delivery' }));
  await waitFor(() => expect(screen.getByText('The sub-agent’s result is still queued')).toBeVisible());
  expect(f.requestEmpty).toHaveBeenCalledWith('POST', '/api/chats/parent/agent-outbox/held');

  f.requestEmpty.mockRejectedValueOnce(new Error('Offline'));
  await userEvent.click(screen.getByRole('button', { name: 'Retry delivery' }));
  await waitFor(() => expect(screen.getByText('Couldn’t deliver the sub-agent’s result')).toBeVisible());

  const stallAgain = () => {
    list('completed');
    view.rerender(app());
    list('completed', [stalled]);
    view.rerender(app());
  };
  stallAgain();
  expect(request).toHaveBeenCalledTimes(2);
  await waitFor(() => expect(first).not.toBeInTheDocument());
  await userEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));
  await waitFor(() => expect(screen.queryByText('Done · Delivery stalled')).toBeNull());
  view.rerender(app(null));
  view.rerender(app());
  expect(request).toHaveBeenCalledTimes(2);

  stallAgain();
  await waitFor(() => expect(screen.getByText('Done · Delivery stalled')).toBeVisible());
  // Sonner does not bring a dismissed id back, so each time it stalls has its own.
  expect(new Set(request.mock.calls.map(([toast]) => toast.id)).size).toBe(3);
  list('completed');
  view.rerender(app());
  await waitFor(() => expect(screen.queryByText('Done · Delivery stalled')).toBeNull());
  act(() => preferences.setState({ delegatedChatResults: true }));
  expect(screen.queryByText('Review filters')).toBeNull();
  request.mockRestore();
});

it('takes a stalled result’s toast away when the daemon switches', async () => {
  list('completed', [{ ...stalled, preview: 'Check the old daemon' }]);
  const view = render(app());
  await waitFor(() => expect(screen.getByText('Check the old daemon')).toBeVisible());
  list('running');
  view.rerender(app(port + 1));
  await waitFor(() => expect(screen.queryByText('Check the old daemon')).toBeNull());
});

it('keeps a dismissal on its own daemon when two daemons share a port', async () => {
  connect('first');
  list('completed', [stalled]);
  const view = render(app());
  await userEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));
  await waitFor(() => expect(screen.queryByText(stalled.preview)).toBeNull());

  view.rerender(app(null));
  connect('other');
  list('completed', [{ ...stalled, preview: 'Check the other daemon' }]);
  view.rerender(app());
  await waitFor(() => expect(screen.getByText('Check the other daemon')).toBeVisible());

  view.rerender(app(null));
  connect('first');
  list('completed', [stalled]);
  view.rerender(app());
  await waitFor(() => expect(screen.queryByText('Check the other daemon')).toBeNull());
  expect(screen.queryByText(stalled.preview)).toBeNull();
});
