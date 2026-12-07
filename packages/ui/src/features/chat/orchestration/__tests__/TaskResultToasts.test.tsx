import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { AgentOutboxEntry } from '@qlan-ro/mainframe-types';
import { ApiRequestError } from '@/lib/api/http';
import { Toaster } from '@/components/ui/sonner';
import { mfToast } from '@/lib/toast';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { TaskResultToasts } from '../TaskResultToasts';

const { requestEmpty } = vi.hoisted(() => ({ requestEmpty: vi.fn().mockResolvedValue(undefined) }));
let items: SessionItem[] = [];

vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (state: { threads: { isLoading: boolean } }) => unknown) =>
    select({ threads: { isLoading: false } }),
}));
vi.mock('../use-session-items', () => ({ useSessionItems: () => items }));
vi.mock('@/lib/api/http', async (original) => ({
  ...(await original<typeof import('@/lib/api/http')>()),
  apiBase: () => '',
  requestEmpty,
}));

function setItems(status: 'running' | 'completed', agentOutbox: AgentOutboxEntry[] = [], hidden = false) {
  items = [
    { id: 'parent', remoteId: 'parent', custom: { agentOutbox } },
    {
      id: 'child',
      remoteId: 'child',
      title: 'Review filters',
      custom: {
        parentChatId: 'parent',
        delegation: { taskId: 't1', role: 'review', status },
        hiddenAutomationChat: hidden,
      },
    },
  ] as SessionItem[];
}

it('raises one outcome after completion and keeps replay quiet across remounts', async () => {
  setItems('running');
  const view = render(
    <>
      <Toaster />
      <TaskResultToasts port={43101} />
    </>,
  );
  setItems('completed');
  view.rerender(
    <>
      <Toaster />
      <TaskResultToasts port={43101} />
    </>,
  );
  expect(await screen.findByText('Done')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Open session' })).toBeVisible();
  view.rerender(<Toaster />);
  view.rerender(
    <>
      <Toaster />
      <TaskResultToasts port={43101} />
    </>,
  );
  expect(screen.getAllByText('Review filters')).toHaveLength(1);
});

it('offers a retry for an already-stalled result and can dismiss its toast', async () => {
  setItems('completed', [
    {
      entryId: 'held',
      fromChatId: 'child',
      preview: 'Check the filter menu',
      systemOriginated: true,
      delivery: 'stalled',
    },
  ]);
  render(
    <>
      <Toaster />
      <TaskResultToasts port={43102} />
    </>,
  );
  expect(await screen.findByText('Done · Delivery stalled')).toBeVisible();
  requestEmpty.mockRejectedValueOnce(new ApiRequestError('Still queued', [], 409));
  await userEvent.click(screen.getByRole('button', { name: 'Retry delivery' }));
  expect(await screen.findByText('Task result is still queued')).toBeVisible();
  expect(requestEmpty).toHaveBeenCalledWith('POST', '/api/chats/parent/agent-outbox/held');
  await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  await waitFor(() => expect(screen.queryByText('Done · Delivery stalled')).toBeNull());
});

it('keeps hidden child outcomes quiet', () => {
  setItems('running', [], true);
  const view = render(
    <>
      <Toaster />
      <TaskResultToasts port={43103} />
    </>,
  );
  setItems('completed', [], true);
  view.rerender(
    <>
      <Toaster />
      <TaskResultToasts port={43103} />
    </>,
  );
  expect(screen.queryByText('Review filters')).toBeNull();
});

it('cleans up stalled actions when the daemon switches', async () => {
  setItems('completed', [
    {
      entryId: 'old-entry',
      fromChatId: 'child',
      preview: 'Check the old daemon',
      systemOriginated: true,
      delivery: 'stalled',
    },
  ]);
  const view = render(
    <>
      <Toaster />
      <TaskResultToasts key={43104} port={43104} />
    </>,
  );
  expect(await screen.findByText('Check the old daemon')).toBeVisible();
  setItems('running');
  view.rerender(
    <>
      <Toaster />
      <TaskResultToasts key={43105} port={43105} />
    </>,
  );
  await waitFor(() => expect(screen.queryByText('Check the old daemon')).toBeNull());
});

it('keeps a dismissed warning quiet on the same daemon until the entry stalls again', async () => {
  const request = vi.spyOn(mfToast, 'request');
  const stalled: AgentOutboxEntry = {
    entryId: 'dismissed',
    fromChatId: 'child',
    preview: 'Check the filter labels',
    systemOriginated: true,
    delivery: 'stalled',
  };
  setItems('completed', [stalled]);
  const notifications = () => (
    <>
      <Toaster />
      <TaskResultToasts port={43107} />
    </>
  );
  const view = render(notifications());
  try {
    expect(await screen.findByText(stalled.preview)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    view.rerender(<Toaster />);
    view.rerender(notifications());
    expect(request).toHaveBeenCalledTimes(1);

    setItems('completed');
    view.rerender(notifications());
    setItems('completed', [stalled]);
    view.rerender(notifications());
    expect(request).toHaveBeenCalledTimes(2);
  } finally {
    request.mockRestore();
  }
});

it('assigns a fresh toast id when an in-flight result becomes stalled again', () => {
  const request = vi.spyOn(mfToast, 'request');
  const stalled: AgentOutboxEntry = {
    entryId: 'retrying',
    fromChatId: 'child',
    preview: 'Validate the report',
    systemOriginated: true,
    delivery: 'stalled',
  };
  setItems('completed', [stalled]);
  const view = render(<TaskResultToasts port={43106} />);
  setItems('completed');
  view.rerender(<TaskResultToasts port={43106} />);
  setItems('completed', [stalled]);
  view.rerender(<TaskResultToasts port={43106} />);
  const ids = request.mock.calls.map(([toast]) => toast.id);
  request.mockRestore();
  expect(ids).toHaveLength(2);
  expect(new Set(ids).size).toBe(2);
});
