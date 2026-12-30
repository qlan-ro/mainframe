/**
 * The random id in the active worker's own database. A pairing ends and is made again, and `local`
 * is whichever daemon runs on this machine, but this id names the data itself: only the worker that
 * answers with it can say that one of its sessions is gone.
 */
import { getActiveDaemon } from './active-daemon';

const listeners = new Set<() => void>();
export function subscribeWorkerDatabase(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let named: { daemonId: string; database: string } | null = null;

export function nameWorkerDatabase(database: string | null): void {
  named = database === null ? null : { daemonId: getActiveDaemon().id, database };
  listeners.forEach((listener) => listener());
}

/** Undefined until the active worker has said it on this connection. */
export function workerDatabase(): string | undefined {
  return named?.daemonId === getActiveDaemon().id ? named.database : undefined;
}
