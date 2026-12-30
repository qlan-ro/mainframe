/**
 * The chat a push notification should open. A delegated task's permission push
 * carries `chatId` = the parent chat and `taskChatId` = the child that raised
 * the request; the prompt lives in the child, so that is where the tap goes.
 */
export function pushTargetChatId(data: Record<string, unknown> | null | undefined): string | null {
  const task = data?.taskChatId;
  if (typeof task === 'string' && task.length > 0) return task;
  const chat = data?.chatId;
  return typeof chat === 'string' && chat.length > 0 ? chat : null;
}

/** The failed automation run a push is about. A push about a chat of a run opens the chat. */
export function pushTargetRunId(data: Record<string, unknown> | null | undefined): string | null {
  const run = data?.runId;
  return pushTargetChatId(data) === null && typeof run === 'string' && run.length > 0 ? run : null;
}

/** Several sessions ended while the person left their computer: the list shows them. */
export const isAboutSessions = (data: Record<string, unknown> | null | undefined): boolean =>
  data?.type === 'sessions_ended';

/** The worker that sent the push. An older one doesn't say. */
export function pushWorkerId(data: Record<string, unknown> | null | undefined): string | undefined {
  const worker = data?.workerId;
  return typeof worker === 'string' && worker.length > 0 ? worker : undefined;
}
