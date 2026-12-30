import { hold, resetOutbox } from '@/features/chat/outbox/__tests__/outbox-kit';
import { vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { createStore, useStore } from 'zustand';
import type { QueuedMessageRef, StoppedBy } from '@qlan-ro/mainframe-types';
import type { QueueTakeBack } from '@/lib/api/chats';
import { TooltipProvider } from '@/components/ui/tooltip';

/** The field, as assistant-ui keeps it: what it holds is what the person would see and send. */
const field = createStore(() => ({ text: '', attachments: [] as { id: string; name: string }[] }));
export const composer = {
  getState: field.getState,
  setText: (text: string) => field.setState({ text }),
  addAttachment: async (file: File) =>
    field.setState((s) => ({ attachments: [...s.attachments, { id: file.name, name: file.name }] })),
  clear: () => field.setState({ text: '', attachments: [] }),
};
export const fieldNow = () => {
  const { text, attachments } = field.getState();
  return { text, files: attachments.map(({ name }) => name) };
};
export const mockChat = {
  transcriptIds: [] as string[],
  queued: {} as Record<string, QueuedMessageRef>,
  stoppedBy: undefined as StoppedBy | undefined,
};
vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({ composer }),
  useAuiState: (select: (s: object) => unknown) =>
    select({ composer: useStore(field), thread: { messages: mockChat.transcriptIds.map((id) => ({ id })) } }),
}));
vi.mock('../../../runtime/use-active-thread-id', () => ({ useActiveThreadId: () => 'chat-1' }));

export const cancelQueued = vi.fn().mockResolvedValue(true);
export const editQueued = vi.fn().mockResolvedValue(undefined);
export const sendHeld = vi.fn().mockResolvedValue(undefined);
export const resumeQueue = vi.fn().mockResolvedValue(undefined);
export const sendQueueNow = vi.fn().mockResolvedValue(undefined);
export const takeQueued = vi.fn<(id: string) => Promise<QueueTakeBack>>();
const { confirmQueuedMessage, queuedMessageStatus } = vi.hoisted(() => ({
  confirmQueuedMessage: vi.fn().mockResolvedValue(undefined),
  queuedMessageStatus: vi.fn(),
}));
vi.mock('@/lib/api/chats', () => ({ confirmQueuedMessage, queuedMessageStatus }));
vi.mock('../../../runtime/chat-extras', () => ({
  useChatExtras: () => ({
    queued: mockChat.queued,
    port: 4200,
    state: {
      chatId: 'chat-1',
      chatConfig: { stoppedBy: mockChat.stoppedBy },
      loadState: { type: 'ready' },
      interactions: { queued: mockChat.queued },
      pendingUserMessages: {},
    },
    cancelQueued,
    askBack: async (ref: QueuedMessageRef) => hold('chat-1', ref, { state: 'asking' }),
    takeQueued,
    editQueued,
    sendHeld,
    resumeQueue,
    sendQueueNow,
  }),
}));

const getAttachment = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/attachments', () => ({ getAttachment }));
const toast = vi.hoisted(() => ({ error: vi.fn(), info: vi.fn() }));
vi.mock('@/lib/toast', () => ({ mfToast: toast }));
const focusVisibleComposer = vi.hoisted(() => vi.fn());
vi.mock('../../focus-composer', () => ({ focusVisibleComposer }));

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
  resetOutbox();
  mockChat.queued = {};
  mockChat.stoppedBy = undefined;
  mockChat.transcriptIds = [];
  composer.clear();
  getAttachment.mockImplementation(async (_port: number, _chat: string, id: string) => ({
    name: `${id}.txt`,
    data: 'YQ==',
    mediaType: 'text/plain',
  }));
});

export { confirmQueuedMessage, focusVisibleComposer, getAttachment, queuedMessageStatus, toast };
