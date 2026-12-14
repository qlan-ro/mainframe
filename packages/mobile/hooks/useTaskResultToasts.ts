import { useEffect, useMemo, useRef } from 'react';
import { isTerminalTaskStatus, type TaskStatus } from '@qlan-ro/mainframe-types';
import { delegatedTasksOf } from '@qlan-ro/mainframe-client-core/sessions/view-model/agent-provenance';
import { chatToSessionItem } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import { useChatsStore } from '../store/chats';
import { useServersStore } from '../store/servers';
import { showToast } from '../store/toast';
import { taskOutcome } from '../lib/delegation';

/**
 * Toasts a task this chat delegated when it is seen to go from active to finished while the
 * chat is on screen. Tasks first seen finished, and changes made while another screen covered
 * this one, stay quiet, so a reload, a refocus or a switch never replays history.
 */
export function useTaskResultToasts(chatId: string, focused: boolean): void {
  const chats = useChatsStore((s) => s.chats);
  const serverId = useServersStore((s) => s.activeId);
  const seen = useRef<{ scope: string; statuses: Map<string, TaskStatus> } | null>(null);
  const rows = useMemo(() => delegatedTasksOf(chats.map(chatToSessionItem), chatId), [chats, chatId]);

  useEffect(() => {
    if (!focused) {
      seen.current = null;
      return;
    }
    const scope = `${serverId ?? ''}\u0000${chatId}`;
    const before = seen.current?.scope === scope ? seen.current.statuses : null;
    seen.current = { scope, statuses: new Map(rows.map((row) => [row.taskId, row.status])) };
    if (!before) return;
    const fresh = rows.filter((row) => {
      const previous = before.get(row.taskId);
      return previous !== undefined && !isTerminalTaskStatus(previous) && isTerminalTaskStatus(row.status);
    });
    const [first] = fresh;
    if (!first) return;
    showToast(
      fresh.length === 1
        ? `"${first.title}" · ${taskOutcome(first.status)}`
        : `${fresh.length} delegated tasks finished`,
    );
  }, [rows, focused, serverId, chatId]);
}
