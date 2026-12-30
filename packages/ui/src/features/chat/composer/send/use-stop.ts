'use client';

/**
 * The composer's Stop (C8): it ends everything running in the session — the
 * turn and every sub-agent, whichever of them waits on a gate — with no
 * confirmation.
 *
 * Counted as sub-agents: background agents and workflows on an adapter whose
 * tasks can be stopped one by one, and delegated tasks. Background commands
 * and monitors are left alone; each has its own Stop in the activity strip.
 * The turn's `session/cancel` stops the turn alone, so each sub-agent gets its
 * own stop, and the toast counts only those seen to stop.
 */
import { isAgentTask } from '@qlan-ro/mainframe-client-core/controller/background-agents';
import { cancelDelegatedTask } from '@/lib/api/background-tasks';
import { mfToast } from '@/lib/toast';
import { TASK_STOP_ADAPTER } from '@/features/session-panel/task-stop';
import { delegatedTasksOf, type DelegatedTaskRow } from '@/features/sessions/view-model/agent-provenance';
import { useSessionItems } from '../../orchestration/use-session-items';
import { isTurnOpen, useChatExtras } from '../../runtime/chat-extras';
import { scope } from '../../outbox/scope';
import { inOrder } from '../../outbox/collection';
import { focusComposerOf } from '../focus-composer';
import { stopAgentTasks } from './stop-agent-tasks';

export interface ComposerStop {
  /** Something is running that Stop would end. */
  available: boolean;
  /** The turn runs or waits on the user, sub-agents aside. */
  running: boolean;
  stopping: boolean;
  /** "the turn and 3 sub-agents". */
  target: string;
  count: number;
  /** Leaves the keyboard in the composer `from` is in. */
  stop: (from: Element | null) => void;
}

const FINISHED: readonly DelegatedTaskRow['status'][] = ['completed', 'failed', 'cancelled', 'interrupted'];

/** Still going, or waiting on the user. A resumed child is a chat of its own again. */
function isOpenTask(row: DelegatedTaskRow): boolean {
  return row.resumedState == null && !FINISHED.includes(row.status);
}

const plural = (n: number) => `${n} sub-agent${n === 1 ? '' : 's'}`;

function stopTarget(running: boolean, agents: number): string {
  if (!running) return plural(agents);
  return agents > 0 ? `the turn and ${plural(agents)}` : 'the turn';
}

function reportStops(work: Promise<number>[], running: boolean) {
  void Promise.allSettled(work).then((results) => {
    const failed = results.find((r) => r.status === 'rejected');
    if (!failed) {
      const stopped = results.reduce((sum, r) => sum + (r as PromiseFulfilledResult<number>).value, 0);
      if (stopped > 0) mfToast.success(running ? `Stopped · ${plural(stopped)} stopped` : `Stopped ${plural(stopped)}`);
      return;
    }
    const { reason } = failed as PromiseRejectedResult;
    console.warn('[composer] stop failed', { reason });
    mfToast.error('Couldn’t stop everything', {
      description: reason instanceof Error ? reason.message : String(reason),
    });
  });
}

export function useComposerStop(): ComposerStop {
  const extras = useChatExtras();
  const running = extras != null && isTurnOpen(extras.state);
  const items = useSessionItems();
  const chatId = extras?.state.chatId ?? null;
  const adapterId = extras?.state.chatConfig?.adapterId;
  const stopsTasks = adapterId === TASK_STOP_ADAPTER;
  const agentTasks = stopsTasks ? Object.values(extras?.state.backgroundTasks ?? {}).filter(isAgentTask) : [];
  const delegated = chatId ? delegatedTasksOf(items, chatId).filter(isOpenTask) : [];
  const agents = agentTasks.length + delegated.length;
  const stopping = extras?.state.runState.type === 'cancelling';

  const stop = (from: Element | null) => {
    if (!extras || chatId == null || stopping || (!running && agents === 0)) return;
    // What "Send now" has not sent yet, with only sub-agents running too.
    if (!running) extras.withholdSends();
    // Each resolves to the sub-agents it was seen to stop.
    const work: Promise<number>[] = [
      stopAgentTasks(
        adapterId,
        chatId,
        agentTasks.map((task) => task.id),
        running,
      ),
      ...delegated.map((row) => cancelDelegatedTask(chatId, row.taskId, { silent: true }).then(() => 1)),
    ];
    if (running) {
      const place = scope(chatId, extras.port);
      const stopped = extras.cancel().then(() => extras.holdParked(place));
      work.push(stopped.then(() => 0));
      void inOrder(chatId, () => stopped.catch(() => {}));
    }
    reportStops(work, running);
    focusComposerOf(from ?? undefined);
  };

  return {
    count: agents + Number(running),
    available: running || agents > 0,
    running,
    stopping,
    target: stopTarget(running, agents),
    stop,
  };
}
