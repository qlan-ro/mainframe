import { useEffect, useMemo, useRef } from 'react';
import { isTerminalTaskStatus } from '@qlan-ro/mainframe-types';
import { delegatedTasksOf } from '@qlan-ro/mainframe-client-core/sessions/view-model/agent-provenance';
import { chatToSessionItem } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import { useChatsStore } from '../store/chats';
import { useServersStore } from '../store/servers';
import { showToast } from '../store/toast';
import { taskOutcome } from '../lib/delegation';

/**
 * Toasts a task this chat delegated when it finishes while the chat is open.
 * The first loaded list is the baseline, so history never replays as toasts.
 */
export function useTaskResultToasts(chatId: string): void {
  const chats = useChatsStore((s) => s.chats);
  const loaded = useChatsStore((s) => s.chatsLoaded);
  const serverId = useServersStore((s) => s.activeId);
  const seen = useRef<{ scope: string; finished: Set<string> } | null>(null);
  const rows = useMemo(() => delegatedTasksOf(chats.map(chatToSessionItem), chatId), [chats, chatId]);

  useEffect(() => {
    const scope = `${serverId ?? ''}\u0000${chatId}`;
    if (!loaded) {
      seen.current = null;
      return;
    }
    const finished = rows.filter((row) => isTerminalTaskStatus(row.status));
    if (seen.current?.scope !== scope) {
      seen.current = { scope, finished: new Set(finished.map((row) => row.taskId)) };
      return;
    }
    const known = seen.current.finished;
    const fresh = finished.filter((row) => !known.has(row.taskId));
    for (const row of fresh) known.add(row.taskId);
    const [first] = fresh;
    if (!first) return;
    showToast(
      fresh.length === 1
        ? `"${first.title}" · ${taskOutcome(first.status)}`
        : `${fresh.length} delegated tasks finished`,
    );
  }, [rows, loaded, serverId, chatId]);
}
