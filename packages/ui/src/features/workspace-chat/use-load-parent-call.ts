import { useEffect, useState } from 'react';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import type { AcpChatController } from '@/features/chat/controller/acp-chat-controller';
import type { ChatThreadState } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { SubagentCall } from '@qlan-ro/mainframe-client-core/transcript/view-model/find-subagent-call';

/**
 * The old way, kept for a daemon that cannot answer `history_around`: page the parent back to the call.
 * Every other daemon reads the call by itself (`useOwnSubagentCall`) and never moves the parent's floor.
 */
/** The transcript was read and doesn’t hold the call, so there is nothing to try again. */
export const NOT_HERE = 'Not in this transcript';

export function useLoadParentCall(
  controller: AcpChatController,
  state: ChatThreadState,
  messages: readonly TranscriptMessage[],
  call: SubagentCall | null,
  target: { toolCallId: string; messageId?: string; nested: boolean; fallback: boolean },
): { error: string | null; retry: () => void } {
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { toolCallId, messageId } = target;
  const partial = controller.isHistoryContext(toolCallId);
  const ready = state.loadState?.type === 'ready';
  const hasMore = state.historyWindow?.hasMore ?? false;
  const needed = target.fallback && !target.nested && ready && (call == null || partial);
  const exhausted = !hasMore || (!partial && messages.some((message) => message.id === messageId));
  useEffect(() => {
    if (!needed || exhausted) return undefined;
    let cancelled = false;
    void controller.loadEarlierLive(toolCallId).then(
      (found) => {
        if (!cancelled && !found) setError(NOT_HERE);
      },
      (cause: unknown) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'The worker didn’t answer');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [controller, needed, exhausted, messages, toolCallId, attempt]);
  const retry = () => {
    setError(null);
    setAttempt((n) => n + 1);
  };
  return { error: needed && exhausted ? NOT_HERE : error, retry };
}
