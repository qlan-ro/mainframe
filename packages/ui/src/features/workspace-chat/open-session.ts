/**
 * "Show this session beside the conversation", from wherever a session is
 * listed: ⌘-click or the menu on a session tab or a sidebar row, a tab dragged
 * onto the chat, or ⌘⇧\. It opens as a workspace tab (W9).
 *
 * Ids here are thread-list item ids, as the strip and the sidebar hold them.
 */
import type { AssistantClient } from '@assistant-ui/react';
import { findByChatId } from '@/features/chat/orchestration/use-session-items';
import { isRegisteredSideChatId } from '@/features/side-chat/side-chat-ids';
import type { SessionCustom } from '@/features/sessions/view-model/chat-to-thread-custom';
import type { ChatTabRole } from '@/store/run-pane';
import { openChatTab, type OpenOptions } from './conversation-tabs';

type Threads = Pick<AssistantClient['threads'], 'getState' | 'item'>;

type ThreadItems = ReturnType<Threads['getState']>['threadItems'];

export function isDraftThread(items: ThreadItems, id: string): boolean {
  const item = findByChatId(items, id);
  return item ? item.remoteId == null : id.startsWith('__LOCALID_');
}

/**
 * Whether the gesture has anywhere to go: the same question `openSessionBeside`
 * answers by returning false, asked WITHOUT performing it. A menu offering the
 * action reads its disabled state from here, so the two can never disagree.
 */
export function canOpenBeside(activeId: string | null | undefined, id: string, items: ThreadItems = []): boolean {
  if (activeId == null || id === activeId) return false;
  if (isDraftThread(items, id) || isDraftThread(items, activeId)) return false;
  const target = findByChatId(items, id)?.remoteId ?? id;
  const active = findByChatId(items, activeId)?.remoteId ?? activeId;
  return target !== active && !isRegisteredSideChatId(target);
}

export function roleOf(custom: SessionCustom | undefined): ChatTabRole {
  if (custom?.delegation != null) return 'task';
  return custom?.parentChatId != null ? 'fork' : 'session';
}

/** False when there is nothing to open beside: the caller then just switches to the session. */
export function openSessionBeside(threads: Threads, id: string, options?: OpenOptions): boolean {
  const { mainThreadId, threadItems } = threads.getState();
  if (!canOpenBeside(mainThreadId, id, threadItems)) return false;
  const item = findByChatId(threadItems, id);
  const target = {
    chatId: item?.remoteId ?? id,
    role: roleOf(item?.custom as SessionCustom | undefined),
    title: item?.title ?? 'Untitled',
  };
  return openChatTab(target, undefined, options);
}

/**
 * A delegated task's own chat, in the workspace beside its parent. An archived
 * one is restored first. With nothing to stand beside, it opens in the column.
 */
export function openTaskTab(threads: AssistantClient['threads'], itemId: string, options?: OpenOptions): void {
  const item = findByChatId(threads.getState().threadItems, itemId);
  if (item?.status === 'archived') void threads.item({ id: item.id }).unarchive();
  if (!openSessionBeside(threads, itemId, options)) threads.switchToThread(itemId);
}
