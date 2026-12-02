const readInvalidations = new Set<(id: string) => void>();

export function invalidateDaemonReads(id: string): void {
  for (const listener of readInvalidations) listener(id);
}

const pausedReads = new Map<string, number>();

export async function withDaemonReadsPaused(id: string, change: () => Promise<void>): Promise<void> {
  const count = pausedReads.get(id) ?? 0;
  pausedReads.set(id, count + 1);
  invalidateDaemonReads(id);
  try {
    await change();
  } finally {
    const remaining = (pausedReads.get(id) ?? 1) - 1;
    if (remaining === 0) pausedReads.delete(id);
    else pausedReads.set(id, remaining);
  }
}

export function subscribeDaemonReadInvalidation(listener: (id: string) => void): () => void {
  readInvalidations.add(listener);
  return () => {
    readInvalidations.delete(listener);
  };
}

export function daemonReadsPaused(id: string): boolean {
  return pausedReads.has(id);
}
