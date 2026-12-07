import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import type { AgentOutboxEntry } from '@qlan-ro/mainframe-types';
import { Toaster } from '@/components/ui/sonner';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { TaskResultToasts } from '../TaskResultToasts';

const { requestEmpty } = vi.hoisted(() => ({ requestEmpty: vi.fn().mockResolvedValue(undefined) }));
let items: SessionItem[] = [];

vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (state: { threads: { isLoading: boolean } }) => unknown) =>
    select({ threads: { isLoading: false } }),
}));
vi.mock('../use-session-items', () => ({ useSessionItems: () => items }));
vi.mock('@/lib/api/http', () => ({ apiBase: () => '', requestEmpty }));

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
  await userEvent.click(screen.getByRole('button', { name: 'Retry delivery' }));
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
