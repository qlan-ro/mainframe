import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { TranscriptMessageLike } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { encode, type Frame } from './frames';

type Row = Frame['rows'][number];
export type Origin = { localId: string; chatId: string; firstId: string; title: string };

function textRows(message: TranscriptMessageLike, rows: Row[]) {
  if (message.role === 'system') return;
  const parts =
    typeof message.content === 'string' ? [{ type: 'text' as const, text: message.content }] : message.content;
  for (const part of parts) {
    if (part.type === 'text' && part.text) {
      rows.push({ id: String(rows.length), role: message.role, text: part.text, complete: true });
    }
    if (part.type === 'tool-call' && message.role === 'assistant') {
      const output = typeof part.result === 'string' ? part.result : '';
      rows.push({
        id: String(rows.length),
        role: 'tool',
        text: [part.toolName, output].filter(Boolean).join('\n'),
        complete: true,
      });
    }
  }
}

export function visibleRows(messages: readonly TranscriptMessageLike[], running: boolean) {
  const rows: Row[] = [];
  let last = -1;
  for (const message of messages) {
    if (message.role === 'user') last = rows.length;
    textRows(message, rows);
  }
  if (running || !rows.slice(Math.max(0, last)).some((row) => row.role === 'assistant')) {
    for (const row of rows.slice(Math.max(0, last))) row.complete = false;
  }
  return rows;
}

function check(state: ChatThreadState, chatId: string, localId: string) {
  const chat = state.chatConfig;
  if (
    !chat ||
    chat.projectId !== localId ||
    chat.id !== chatId ||
    chat.status === 'archived' ||
    chat.temporary ||
    chat.automationRunId ||
    chat.noProject ||
    state.loadState.type !== 'ready' ||
    state.windowMessages
  )
    throw new Error('Open this session at the latest reply and try again.');
  return chat;
}

export function view(state: ChatThreadState, origin: Origin) {
  check(state, origin.chatId, origin.localId);
  const start = state.messages.findIndex((row) => row.id === origin.firstId);
  if (start < 0) throw new Error('Load the start of the shared conversation to resume sharing.');
  const rows = visibleRows(state.messages.slice(start), state.runState.type !== 'idle');
  if (!rows.length) throw new Error('There are no messages to share yet.');
  return { title: origin.title, rows };
}

export function review(state: ChatThreadState, chatId: string, localId: string) {
  const chat = check(state, chatId, localId);
  if (state.historyWindow.hasMore || state.historyWindow.loading)
    throw new Error('Load the earlier messages before sharing this session.');
  const firstId = state.messages.find((row) => row.role === 'user')?.id;
  if (!firstId) throw new Error('Send a message before sharing this session.');
  const origin = { chatId, localId, firstId, title: chat.title || 'Shared session' };
  const frame = { ...view(state, origin), revision: crypto.randomUUID() };
  encode(frame);
  return { origin, frame };
}
