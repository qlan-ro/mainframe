import { vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';

export const composer = { getState: () => ({ text: 'draft' }), setText: vi.fn(), addAttachment: vi.fn() };
export const mockChat = { transcriptIds: [] as string[], queued: {} as Record<string, QueuedMessageRef> };
vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({ composer }),
  useAuiState: (select: (s: { thread: { messages: { id: string }[] } }) => unknown) =>
    select({ thread: { messages: mockChat.transcriptIds.map((id) => ({ id })) } }),
}));

export const cancelQueued = vi.fn().mockResolvedValue(true);
export const editQueued = vi.fn().mockResolvedValue(undefined);
export const sendHeld = vi.fn().mockResolvedValue(undefined);
export const resumeQueue = vi.fn().mockResolvedValue(undefined);
export const sendQueueNow = vi.fn().mockResolvedValue(undefined);
const confirmQueuedMessage = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('@/lib/api/chats', () => ({ confirmQueuedMessage }));
vi.mock('../../../runtime/chat-extras', () => ({
  useChatExtras: () => ({
    queued: mockChat.queued,
    port: 4200,
    state: { chatId: 'chat-1' },
    cancelQueued,
    editQueued,
    sendHeld,
    resumeQueue,
    sendQueueNow,
  }),
}));

export const startEdit = vi.fn();
vi.mock('../../edit/composer-edit-context', () => ({ useComposerEdit: () => ({ startEdit }) }));
vi.mock('@/lib/api/attachments', () => ({
  getAttachment: vi.fn(async (_port: number, _chat: string, id: string) => ({
    name: `${id}.txt`,
    data: 'YQ==',
    mediaType: 'text/plain',
  })),
}));
const toast = vi.hoisted(() => ({ error: vi.fn(), info: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: toast }));
const focusVisibleComposer = vi.hoisted(() => vi.fn());
vi.mock('../../focus-composer', () => ({ focusVisibleComposer }));

import { useHeldQueue } from '../held-queue-store';
import { QueuedRows } from '../QueuedRows';

export const ref = (id: string, second: number, overrides: Partial<QueuedMessageRef> = {}): QueuedMessageRef => ({
  messageId: id,
  chatId: 'chat-1',
  uuid: `u-${id}`,
  content: `text ${id}`,
  timestamp: `2026-11-24T10:00:0${second}.000Z`,
  ...overrides,
});

export const queue = (...refs: QueuedMessageRef[]) => Object.fromEntries(refs.map((r) => [r.messageId, r]));
export function renderRows() {
  const tree = () => (
    <TooltipProvider>
      <QueuedRows />
    </TooltipProvider>
  );
  const view = render(tree());
  return { container: view.container, update: () => view.rerender(tree()) };
}
export const rows = () => screen.getAllByTestId('chat-queued-message');
export const rowIds = () => rows().map((row) => row.dataset.queuedId);

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  useHeldQueue.setState({ byChat: {} });
  mockChat.queued = {};
  mockChat.transcriptIds = [];
});

export { confirmQueuedMessage, focusVisibleComposer, toast };
