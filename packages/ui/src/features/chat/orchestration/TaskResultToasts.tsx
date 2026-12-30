import { useEffect, useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { isTerminalTaskStatus, type TaskStatus } from '@qlan-ro/mainframe-types';
import { ApiRequestError } from '@/lib/api/http';
import { retryAgentOutboxEntry } from '@/lib/api/chats';
import { useIsWriting } from '@/features/chat/composer/writing';
import { holdFailure } from '@/features/request-toasts/held-failures';
import { useRequestToastPreferences } from '@/features/request-toasts/request-toast-preferences';
import { sessionListEpoch, useSessionListLoadState } from '@/features/sessions/runtime/list-load-state';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { delegatedStopKey, wasStoppedHere } from '@/features/session-panel/use-stop';
import { useSessionItems } from './use-session-items';

interface SeenTasks {
  epoch: number;
  port: number;
  finished: Set<string>;
  dismissed: Set<string>;
  stalled: Map<string, string>;
}

let generation = 0;
const seenByDaemon = new Map<string, SeenTasks>();

function taskHistory(daemonId: string, port: number, epoch: number, failed: boolean) {
  const previous = seenByDaemon.get(daemonId);
  if (previous?.epoch === epoch && previous.port === port) return { seen: previous, initial: false };
  if (failed) return null;
  const seen: SeenTasks = {
    epoch,
    port,
    finished: new Set(),
    dismissed: previous?.dismissed ?? new Set(),
    stalled: new Map(),
  };
  seenByDaemon.set(daemonId, seen);
  return { seen, initial: true };
}

function StalledActions({ retry, dismiss }: { retry: () => Promise<void>; dismiss: () => void }) {
  const [pending, setPending] = useState(false);

  async function send() {
    setPending(true);
    try {
      await retry();
    } catch (error) {
      mfToast.warning(
        error instanceof ApiRequestError && error.status === 409
          ? 'The sub-agent’s result is still queued'
          : 'Couldn’t deliver the sub-agent’s result',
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
      <button type="button" data-button="" data-cancel="" data-testid="task-result-dismiss" onClick={dismiss}>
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
  const stalledEntries = new Set<string>();
  for (const [chatId, parent] of visible) {
    if (!chatId) continue;
    for (const entry of parent.custom.agentOutbox ?? []) {
      if (!entry.systemOriginated || entry.delivery !== 'stalled') continue;
      stalledEntries.add(entry.entryId);
      const child = visible.get(entry.fromChatId);
      const task = child?.custom.delegation;
      if (!task || !isTerminalTaskStatus(task.status)) continue;
      seen.finished.add(task.taskId);
      if (seen.dismissed.has(entry.entryId)) continue;
      const previousId = seen.stalled.get(entry.entryId);
      const id = previousId ?? `task-result-${port}-${task.taskId}#${++generation}`;
      stalled.set(entry.entryId, id);
      if (previousId) continue;
      const retry = () => retryAgentOutboxEntry(port, chatId, entry.entryId);
      const dismiss = () => {
        seen.dismissed.add(entry.entryId);
        seen.stalled.delete(entry.entryId);
        mfToast.dismiss(id);
      };
      mfToast.request({
        id,
        tone: 'warning',
        title: entry.preview,
        body: (
          <>
            <span>{outcome(task.status)} · Delivery stalled</span>
            <StalledActions retry={retry} dismiss={dismiss} />
          </>
        ),
      });
    }
  }
  for (const entryId of seen.dismissed) {
    if (!stalledEntries.has(entryId)) seen.dismissed.delete(entryId);
  }
  return stalled;
}

export function TaskResultToasts({ port }: { port: number }) {
  const items = useSessionItems();
  const showResults = useRequestToastPreferences((s) => s.delegatedChatResults);
  const loading = useAuiState((s) => s.threads.isLoading);
  const epoch = useSessionListLoadState((s) => (s.loaded ? sessionListEpoch() : null));
  const failed = useSessionListLoadState((s) => s.failed);
  const daemonId = getActiveDaemon().id;

  useEffect(
    () => () => {
      const seen = seenByDaemon.get(daemonId);
      for (const id of seen?.stalled.values() ?? []) mfToast.dismiss(id);
      seen?.stalled.clear();
    },
    [daemonId, epoch, port],
  );

  useEffect(() => {
    if (loading || epoch === null) return;
    const history = taskHistory(daemonId, port, epoch, failed);
    if (!history) return;
    const { seen, initial } = history;
    const notify = showResults && !initial;
    const visible = new Map(
      items.filter((item) => !item.custom.hiddenAutomationChat).map((item) => [item.remoteId, item]),
    );
    const stalled = stalledToasts(port, visible, seen);
    for (const [entryId, id] of seen.stalled) {
      if (!stalled.has(entryId)) mfToast.dismiss(id);
    }
    seen.stalled = stalled;
    for (const [chatId, child] of visible) {
      const task = child.custom.delegation;
      if (!chatId || !task || !isTerminalTaskStatus(task.status) || seen.finished.has(task.taskId)) continue;
      if (notify && (!child.custom.parentChatId || !visible.has(child.custom.parentChatId))) continue;
      seen.finished.add(task.taskId);
      if (!notify) continue;
      if (task.status === 'completed') continue;
      if (task.status === 'cancelled' && wasStoppedHere(delegatedStopKey(child.custom.parentChatId, task.taskId)))
        continue;
      if (useIsWriting.getState()) {
        // Its mark in the sidebar is enough for one that is done.
        if (task.status === 'failed') holdFailure({ chatId, session: child.title ?? 'Sub-agent' });
        continue;
      }
      mfToast({
        id: `task-result-${port}-${task.taskId}`,
        type: 'warning',
        title: child.title ?? 'Sub-agent',
        description: outcome(task.status),
        chatId,
      });
    }
  }, [daemonId, epoch, failed, items, loading, port, showResults]);

  return null;
}
