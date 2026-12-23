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

/** The worker that sent the push. An older one doesn't say. */
export function pushWorkerId(data: Record<string, unknown> | null | undefined): string | undefined {
  const worker = data?.workerId;
  return typeof worker === 'string' && worker.length > 0 ? worker : undefined;
}
