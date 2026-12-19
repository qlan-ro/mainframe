import type { PrivateForkRow } from '@qlan-ro/mainframe-types';
import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { visibleRows } from '../branch-view/projection';
import { MoveRefused } from './move-flow';

const MAX_ROWS = 5000;

export interface MoveSource {
  chatId: string;
  localId: string;
  adapterId: string;
  title: string;
  rows: PrivateForkRow[];
}

function eligible(state: ChatThreadState, chatId: string) {
  const chat = state.chatConfig;
  if (
    !chat ||
    chat.id !== chatId ||
    chat.status === 'archived' ||
    chat.temporary ||
    chat.automationRunId ||
    chat.noProject ||
    chat.parentChatId
  )
    throw new MoveRefused('Only an ordinary project session can continue on another worker.');
  if (state.runState.type !== 'idle' || chat.isRunning || (chat.displayStatus && chat.displayStatus !== 'idle'))
    throw new MoveRefused('Wait until the session is idle.');
  if (state.loadState.type !== 'ready' || state.windowMessages)
    throw new MoveRefused('Open this session at the latest reply and try again.');
  if (state.historyWindow.hasMore || state.historyWindow.loading)
    throw new MoveRefused('Load the earlier messages before moving this session.');
  return chat;
}

/** The whole completed conversation as text rows; refuses rather than shortens. */
export function moveSource(state: ChatThreadState, chatId: string, title?: string): MoveSource {
  const chat = eligible(state, chatId);
  const rows = visibleRows(state.messages, false).map(({ role, text, complete }) => ({ role, text, complete }));
  if (!rows.length) throw new MoveRefused('Send a message before moving this session.');
  const last = [...state.messages].reverse().find((message) => message.role !== 'system');
  const failed = last?.role === 'assistant' && last.status?.type === 'incomplete';
  const toolsOnly = rows[rows.length - 1]?.role === 'tool' && last?.status?.type === 'complete';
  if (failed || (!toolsOnly && rows.some((row) => !row.complete))) {
    throw new MoveRefused(
      'The last reply didn’t finish. Send a follow-up and get a complete reply before moving this session.',
    );
  }
  if (toolsOnly) for (const row of rows) row.complete = true;
  if (rows.length > MAX_ROWS) throw new MoveRefused('This conversation is too long to move.');
  return { chatId, localId: chat.projectId, adapterId: chat.adapterId, title: chat.title || title || 'Session', rows };
}
