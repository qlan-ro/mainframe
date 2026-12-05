import { browserFetch } from './browser-fetch';
import { createBackgroundTasksApi } from '@qlan-ro/mainframe-client-core/api/background-tasks';
import * as http from './http';
import { mfToast } from '@/lib/toast';
export type { BackgroundTaskOutput } from '@qlan-ro/mainframe-client-core/api/background-tasks';

const {
  listBackgroundTasks,
  stopBackgroundTask: stopTask,
  cancelDelegatedTask,
  readBackgroundTaskOutput,
} = createBackgroundTasksApi(http, browserFetch);

export { listBackgroundTasks, cancelDelegatedTask, readBackgroundTaskOutput };

export async function stopBackgroundTask(chatId: string, taskId: string): Promise<void> {
  if (await stopTask(chatId, taskId)) mfToast.warning("Stopped, but some child processes couldn't be checked.");
}
