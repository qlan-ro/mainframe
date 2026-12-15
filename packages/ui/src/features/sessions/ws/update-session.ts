import type { useAui } from '@assistant-ui/react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { threadIndex } from '@qlan-ro/mainframe-client-core/sessions/view-model/thread-index';
import { chatToThreadCustom } from '../view-model/chat-to-thread-custom';
import { sameData } from '../view-model/same-data';

type Threads = ReturnType<typeof useAui>['threads'];

export function updateSession(threads: Threads, chat: Chat, reload: () => void) {
  const snapshot = threads.getState();
  const entry = threadIndex(snapshot.threadItems).byId.get(chat.id);
  if (!entry && (chat.automationRunId || chat.delegation)) return;
  const next = chatToThreadCustom(chat);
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
