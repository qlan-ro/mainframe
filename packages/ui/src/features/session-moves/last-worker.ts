/** The workers chats were handed off to from this device, the last one first. */
import { guardedLocalStorage } from '@/lib/guarded-storage';

const KEY = 'mf:hand-off-workers';
const KEPT = 5;

function read(): string[] {
  try {
    const saved: unknown = JSON.parse(guardedLocalStorage.getItem(KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function rememberHandOffWorker(id: string): void {
  const others = read().filter((known) => known !== id);
  guardedLocalStorage.setItem(KEY, JSON.stringify([id, ...others].slice(0, KEPT)));
}

/** The one used last among `workers`. A chat that comes back leaves the last one behind, so an earlier one counts then. */
export function lastHandOffWorker<T extends { id: string }>(workers: readonly T[]): T | undefined {
  for (const id of read()) {
    const found = workers.find((worker) => worker.id === id);
    if (found) return found;
  }
  return undefined;
}
