import { useLiveMessages } from '../runtime/use-live-messages';
import type { TaskResultMarker } from '@qlan-ro/mainframe-client-core/transcript/markers/agent-message';
import { taskResult } from '@qlan-ro/mainframe-client-core/transcript/markers/task-results';

/** The result the daemon delivered for a task, once it is in the loaded history. */
export function useTaskResult(taskId: string | undefined): TaskResultMarker | undefined {
  // Each message's results are parsed once and kept, so the selected object is stable.
  return useLiveMessages((messages) => (taskId ? taskResult(messages, taskId) : undefined));
}
