import type { AssistantClient } from '@assistant-ui/react';
import { findByChatId } from '@/features/chat/orchestration/use-session-items';
import { watchTurn } from '@/features/sessions/navigation-turn';
import { onFieldUse } from '@/lib/field-use';

type Threads = Pick<AssistantClient['threads'], 'getState'>;

/**
 * Waits for a chat the daemon opens beside `sessionId`. `takesFocus` is false when
 * the person has gone elsewhere since: to another session, or to a field they use.
 */
export async function openLateChat<T>(
  threads: Threads,
  sessionId: string | null | undefined,
  request: Promise<T>,
): Promise<{ chat: T; takesFocus: boolean }> {
  const nothingPicked = watchTurn();
  let fieldUsed = false;
  const stop = onFieldUse(() => {
    fieldUsed = true;
  });
  try {
    const chat = await request;
    const { mainThreadId, threadItems } = threads.getState();
    const onScreen =
      sessionId != null && (mainThreadId === sessionId || findByChatId(threadItems, sessionId)?.id === mainThreadId);
    return { chat, takesFocus: onScreen && nothingPicked() && !fieldUsed };
  } finally {
    stop();
  }
}
