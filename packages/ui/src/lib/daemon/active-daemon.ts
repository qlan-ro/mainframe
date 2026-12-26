import { buildLocalTarget } from './local-target';
import type { DaemonTarget } from '@qlan-ro/mainframe-types';

let active = buildLocalTarget(0);
const listeners = new Set<(t: DaemonTarget) => void>();

export function getActiveDaemon(): DaemonTarget {
  return active;
}
/** Call it before a request. The answer says whether that worker is still the active one. */
export function sameWorkerCheck(): () => boolean {
  const { id } = active;
  return () => active.id === id;
}
export function setActiveDaemon(t: DaemonTarget): void {
  active = t;
  for (const cb of listeners) cb(t);
}
/**
 * Swap the bearer token of the active target in place after a re-pair.
 *
 * Deliberately not `setActiveDaemon` through `switchTo`: that disposes the WS,
 * the controllers and remounts the daemon-scoped subtree, which
 * would end the session the user is repairing.
 */
export function updateActiveDaemonToken(id: string, token: string): void {
  if (active.id !== id) return;
  setActiveDaemon({ ...active, token });
}

export function subscribeActiveDaemon(cb: (t: DaemonTarget) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
