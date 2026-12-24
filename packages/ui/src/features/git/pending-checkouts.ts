/** Branch switches still running in a project's own folders, for a new session's first message to wait on. */
const pending = new Map<string, Promise<boolean>>();

/** Starts a switch once the one before it has ended, so the last branch picked is the one that stays. */
export function trackCheckout(projectId: string, checkout: () => Promise<boolean>): Promise<boolean> {
  const earlier = pending.get(projectId);
  const switched = earlier ? earlier.then(checkout, checkout) : checkout();
  pending.set(projectId, switched);
  const settle = () => {
    if (pending.get(projectId) === switched) pending.delete(projectId);
  };
  void switched.then(settle, settle);
  return switched;
}

/** Resolves to whether the branch was switched; undefined when no switch is running. */
export function pendingCheckout(projectId: string): Promise<boolean> | undefined {
  return pending.get(projectId);
}
