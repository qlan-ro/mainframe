import type { useAui } from '@assistant-ui/react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { threadIndex } from '@qlan-ro/mainframe-client-core/sessions/view-model/thread-index';
import { chatToThreadCustom } from '../view-model/chat-to-thread-custom';
import { isSideChat } from '../../side-chat/side-chat-ids';
import { sameData } from '../view-model/same-data';

type Threads = ReturnType<typeof useAui>['threads'];

function updateSession(threads: Threads, chat: Chat, reload: () => void, buffered = false) {
  const snapshot = threads.getState();
  const entries = threadIndex(snapshot.threadItems).byId;
  const entry = entries.get(chat.id);
  if (!entry && (chat.automationRunId || chat.delegation)) return;
  if (!entry && chat.parentChatId && isSideChat(chat)) {
    const parent = entries.get(chat.parentChatId)?.custom;
    if (parent?.sideChatId === chat.id && parent.sideChatWaiting === (chat.displayStatus === 'waiting')) return;
  }
  const next = chatToThreadCustom(chat);
  if (buffered && typeof entry?.custom?.updatedAt === 'number' && entry.custom.updatedAt > next.custom.updatedAt)
    return;
  if (!entry || entry.status !== next.status || entry.title !== next.title || snapshot.isLoading) {
    reload();
    return;
  }
  const custom = {
    ...next.custom,
    ...(entry.custom?.hiddenAutomationChat === true && { hiddenAutomationChat: true }),
    ...(chat.delegation == null && entry.custom?.delegation ? { delegation: entry.custom.delegation } : {}),
  };
  if (!sameData(entry.custom, custom)) threads.item({ id: entry.id }).updateCustom(custom);
}

export function sessionUpdates(threads: Threads, reload: () => void) {
  const pending = new Map<string, Chat>();
  let refresh = false;
  return {
    receive(chat: Chat) {
      if (threads.getState().isLoading) {
        pending.set(chat.id, chat);
        return;
      }
      pending.delete(chat.id);
      updateSession(threads, chat, reload);
    },
    reconnect() {
      if (threads.getState().isLoading) refresh = true;
      else reload();
    },
    flush() {
      if (threads.getState().isLoading) return;
      for (const chat of pending.values()) {
        updateSession(
          threads,
          chat,
          () => {
            refresh = true;
          },
          true,
        );
      }
      pending.clear();
      if (refresh) {
        refresh = false;
        reload();
      }
    },
  };
}
