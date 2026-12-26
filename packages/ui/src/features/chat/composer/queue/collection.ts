const pending = new Map<string, Promise<void>>();

// Stop publishes withdrawals separately, then identifies any messages still parked on the daemon.
export function inOrder(chatId: string, run: () => Promise<void>): Promise<void> {
  const next = (pending.get(chatId) ?? Promise.resolve()).then(run, run);
  pending.set(chatId, next);
  return next.finally(() => {
    if (pending.get(chatId) === next) pending.delete(chatId);
  });
}
