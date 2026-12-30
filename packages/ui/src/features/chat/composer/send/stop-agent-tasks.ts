/**
 * The composer Stop's background agents and workflows, each stopped on its own as its row's Stop
 * does (`taskStop`). The daemon's task list says which launch each one is, which the chat's
 * activity leaves out. A foreground one is the turn's own work, which the turn's `session/cancel`
 * stops. Resolves to how many were seen to stop, and rejects when one cannot be stopped.
 */
import type { WorkEnd } from '@qlan-ro/mainframe-client-core';
import type { BackgroundTask } from '@qlan-ro/mainframe-types';
import { taskStop } from '@/features/session-panel/task-stop';
import { listBackgroundTasks } from '@/lib/api/background-tasks';

export async function stopAgentTasks(
  adapterId: string | undefined,
  chatId: string,
  ids: readonly string[],
  turnRuns: boolean,
): Promise<number> {
  if (ids.length === 0) return 0;
  const listed = await listBackgroundTasks(chatId);
  const own = listed.filter((task) => ids.includes(task.id) && task.status === 'running');
  const ends = await Promise.allSettled(
    own.filter((task) => !(turnRuns && task.foreground)).map((task) => stopOne(adapterId, chatId, task)),
  );
  const failed = ends.find((end) => end.status === 'rejected');
  if (failed) throw failed.reason;
  return ends.filter((end) => end.status === 'fulfilled' && end.value === 'stopped').length;
}

function stopOne(adapterId: string | undefined, chatId: string, task: BackgroundTask): Promise<WorkEnd> {
  const stop = taskStop(adapterId, chatId, task);
  if (stop) return stop();
  const title = task.description || task.command || 'A sub-agent';
  const reason = task.recovered
    ? 'This work started before a restart, so it can’t be stopped here.'
    : `“${title}” can no longer be stopped here.`;
  return Promise.reject(new Error(reason));
}
