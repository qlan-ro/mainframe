import { useCallback, useState } from 'react';
import { ApiRequestError, cancelDelegatedTask } from '../lib/api';
import { showToast } from '../store/toast';

/** Stops a task the chat delegated, and says why when it can't. */
export function useCancelTask(parentChatId: string) {
  const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
  const cancel = useCallback(
    async (taskId: string) => {
      setPending((prev) => new Set(prev).add(taskId));
      try {
        await cancelDelegatedTask(parentChatId, taskId);
      } catch (err) {
        // A 404: the task finished between the render and the tap. Anything else left it running.
        console.warn('[chat] cancelDelegatedTask failed', err);
        showToast(
          err instanceof ApiRequestError && err.status === 404
            ? 'That sub-agent already finished'
            : 'Couldn’t stop the sub-agent. Try again.',
        );
      } finally {
        setPending((prev) => {
          const next = new Set(prev);
          next.delete(taskId);
          return next;
        });
      }
    },
    [parentChatId],
  );
  return { pending, cancel };
}
