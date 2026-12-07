import { useEffect, useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { isTerminalTaskStatus, type TaskStatus } from '@qlan-ro/mainframe-types';
import { ApiRequestError, apiBase, requestEmpty } from '@/lib/api/http';
import { mfToast } from '@/lib/toast';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { useSessionItems } from './use-session-items';

interface SeenTasks {
  finished: Set<string>;
  stalled: Map<string, string>;
}

let generation = 0;
const seenByPort = new Map<number, SeenTasks>();

function StalledActions({ id, retry }: { id: string; retry: () => Promise<void> }) {
  const [pending, setPending] = useState(false);

  async function send() {
    setPending(true);
    try {
      await retry();
    } catch (error) {
      mfToast.warning(
        error instanceof ApiRequestError && error.status === 409
          ? 'Task result is still queued'
          : 'Could not retry task result delivery',
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div data-request-actions="" className="mt-2 flex flex-wrap justify-end gap-1.5">
      <button
        type="button"
        data-button=""
        data-testid="task-result-retry"
        disabled={pending}
        onClick={() => void send()}
      >
        Retry delivery
      </button>
      <button
        type="button"
        data-button=""
        data-cancel=""
        data-testid="task-result-dismiss"
        onClick={() => mfToast.dismiss(id)}
      >
        Dismiss
      </button>
    </div>
  );
}

function outcome(status: TaskStatus) {
  if (status === 'completed') return 'Done';
  if (status === 'failed') return 'Failed';
  return 'Stopped';
}

function stalledToasts(port: number, visible: Map<string | undefined, SessionItem>, seen: SeenTasks) {
  const stalled = new Map<string, string>();
  for (const [chatId, parent] of visible) {
    if (!chatId) continue;
    for (const entry of parent.custom.agentOutbox ?? []) {
      if (!entry.systemOriginated || entry.delivery !== 'stalled') continue;
      const child = visible.get(entry.fromChatId);
      const task = child?.custom.delegation;
      if (!task || !isTerminalTaskStatus(task.status)) continue;
      const previousId = seen.stalled.get(task.taskId);
      const id = previousId ?? `task-result-${port}-${task.taskId}#${++generation}`;
      stalled.set(task.taskId, id);
      seen.finished.add(task.taskId);
      if (previousId) continue;
      const retry = () =>
        requestEmpty(
          'POST',
          `${apiBase(port)}/api/chats/${encodeURIComponent(chatId)}/agent-outbox/${encodeURIComponent(entry.entryId)}`,
        );
      mfToast.request({
        id,
        tone: 'warning',
        title: entry.preview,
        body: (
          <>
            <span>{outcome(task.status)} · Delivery stalled</span>
            <StalledActions id={id} retry={retry} />
          </>
        ),
      });
    }
  }
  return stalled;
}

export function TaskResultToasts({ port }: { port: number }) {
  const items = useSessionItems();
  const loading = useAuiState((s) => s.threads.isLoading);

  useEffect(
    () => () => {
      const seen = seenByPort.get(port);
      for (const id of seen?.stalled.values() ?? []) mfToast.dismiss(id);
      seen?.stalled.clear();
    },
    [port],
  );

  useEffect(() => {
    if (loading) return;
    const previous = seenByPort.get(port);
    const seen = previous ?? { finished: new Set<string>(), stalled: new Map<string, string>() };
    seenByPort.set(port, seen);
    const visible = new Map(
      items.filter((item) => !item.custom.hiddenAutomationChat).map((item) => [item.remoteId, item]),
    );
    const stalled = stalledToasts(port, visible, seen);
    for (const [taskId, id] of seen.stalled) {
      if (!stalled.has(taskId)) mfToast.dismiss(id);
    }
    seen.stalled = stalled;
    for (const [chatId, child] of visible) {
      const task = child.custom.delegation;
      if (!chatId || !task || !isTerminalTaskStatus(task.status) || seen.finished.has(task.taskId)) continue;
      if (!child.custom.parentChatId || !visible.has(child.custom.parentChatId)) continue;
      seen.finished.add(task.taskId);
      if (!previous) continue;
      mfToast({
        id: `task-result-${port}-${task.taskId}`,
        type: task.status === 'completed' ? 'success' : 'warning',
        title: child.title ?? 'Delegated task',
        description: outcome(task.status),
        chatId,
      });
    }
  }, [items, loading, port]);

  return null;
}
