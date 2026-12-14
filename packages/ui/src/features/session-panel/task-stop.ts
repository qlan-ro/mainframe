/**
 * Stop for one background task of a chat. A task the daemon announced as cancellable on the chat's
 * facade connection stops over ACP: `terminal/cancel`, `tool_call/cancel`, or `session/cancel` on
 * its child, which a foreground agent's child offers too. Other foreground work, a shell or an
 * agent with no child, keeps the REST kill, since the daemon puts none of it on ACP. Work that
 * ended, withdrew its stop, or was announced on a connection or resume that is gone offers no
 * Stop, and is never stopped another way.
 */
import { useSyncExternalStore } from 'react';
import type { WorkEnd } from '@qlan-ro/mainframe-client-core';
import type { BackgroundTask } from '@qlan-ro/mainframe-types';
import { stopBackgroundTask } from '@/lib/api/background-tasks';
import { getAcpFacadeClient } from '@/lib/daemon/acp-clients';

/** The only CLI that can stop one background task on its own. */
export const TASK_STOP_ADAPTER = 'claude';

type StopTask = Pick<BackgroundTask, 'id' | 'kind' | 'toolUseId' | 'recovered' | 'foreground'>;

/** Undefined when nothing can stop `task` on its own. */
export function taskStop(
  adapterId: string | undefined,
  chatId: string,
  task: StopTask,
): (() => Promise<WorkEnd>) | undefined {
  if (adapterId !== TASK_STOP_ADAPTER || task.recovered) return undefined;
  const { work } = getAcpFacadeClient(adapterId);
  const target = work.targetFor(chatId, task);
  if (target) return () => work.stop(target);
  return task.foreground ? () => stopBackgroundTask(chatId, task.id).then(() => 'stopped') : undefined;
}

const noSubscription = () => () => {};

/** Renders again as the adapter's connection learns, or forgets, what it can stop. */
export function useTaskStops(adapterId: string | undefined): void {
  const work = adapterId === TASK_STOP_ADAPTER ? getAcpFacadeClient(adapterId).work : undefined;
  useSyncExternalStore(work?.subscribe ?? noSubscription, () => work?.version ?? 0);
}
