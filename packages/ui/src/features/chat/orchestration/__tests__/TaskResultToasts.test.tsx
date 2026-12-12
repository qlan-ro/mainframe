import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import type { AgentOutboxEntry, TaskStatus } from '@qlan-ro/mainframe-types';
import { ApiRequestError } from '@/lib/api/http';
import { Toaster } from '@/components/ui/sonner';
import { mfToast } from '@/lib/toast';
import { useSettingsStore } from '@/store/settings';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { useRequestToastPreferences as preferences } from '@/features/request-toasts/request-toast-preferences';
import { TaskResultToasts } from '../TaskResultToasts';

const f = vi.hoisted(() => ({ requestEmpty: vi.fn(), items: [] as SessionItem[] }));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (state: { threads: { isLoading: boolean } }) => unknown) =>
    select({ threads: { isLoading: false } }),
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

// What a daemon's toasts said is kept per port, for as long as the app runs.
let port = 43100;
beforeEach(() => {
  port++;
  preferences.setState(preferences.getInitialState());
  useSettingsStore.getState().loadGeneral({});
});
afterEach(() => {
  cleanup();
  toast.dismiss();
  preferences.persist.clearStorage();
});
const app = (at: number | null = port) => (
  <>
    <Toaster />
    {at !== null && <TaskResultToasts key={at} port={at} />}
  </>
);

it('shows only new visible results once across remounts with Task Complete off', async () => {
  useSettingsStore.getState().patchGeneral({ notifications: { chat: { taskComplete: false } } });
  list('running');
  const view = render(app());
  list('completed');
  view.rerender(app());
  expect(await screen.findByText('Done')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Open session' })).toBeVisible();
  view.rerender(app(null));
  view.rerender(app());
  expect(screen.getAllByText('Review filters')).toHaveLength(1);
  expect(screen.queryByText(/Run an automation|Audit the store/)).toBeNull();
});

it.each([
  ['completed', 'Done'],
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
  f.items = [...f.items, child('fresh', 'New review', status)] as SessionItem[];
  view.rerender(app());
  expect(await screen.findByText('New review')).toBeVisible();
  expect(screen.getAllByText(label)).toHaveLength(1);
  expect(screen.queryByText('Review filters')).toBeNull();
  act(() => preferences.setState({ delegatedChatResults: false }));
  expect(screen.getByText('New review')).toBeVisible();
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
  const first = await screen.findByText('Done · Delivery stalled');
  expect(first).toBeVisible();
  f.requestEmpty.mockRejectedValueOnce(new ApiRequestError('Still queued', [], 409));
  await userEvent.click(screen.getByRole('button', { name: 'Retry delivery' }));
  expect(await screen.findByText('Task result is still queued')).toBeVisible();
  expect(f.requestEmpty).toHaveBeenCalledWith('POST', '/api/chats/parent/agent-outbox/held');

  f.requestEmpty.mockRejectedValueOnce(new Error('Offline'));
  await userEvent.click(screen.getByRole('button', { name: 'Retry delivery' }));
  expect(await screen.findByText('Could not retry task result delivery')).toBeVisible();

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
  expect(await screen.findByText('Done · Delivery stalled')).toBeVisible();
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
  expect(await screen.findByText('Check the old daemon')).toBeVisible();
  list('running');
  view.rerender(app(++port));
  await waitFor(() => expect(screen.queryByText('Check the old daemon')).toBeNull());
});
