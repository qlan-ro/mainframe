import { getActiveDaemon } from '@/lib/daemon/active-daemon';

export const MEMORY_LIMIT = 4000;

export function memoryKey(accountId: string | null, projectId: string) {
  return 'mf:project-memory:' + JSON.stringify([accountId, getActiveDaemon().id, projectId]);
}

/** As `keepOwnNotes`, for the memory: one kept while signed in wins. */
export function keepOwnMemory(accountId: string, projectId: string) {
  const mine = memoryKey(accountId, projectId);
  const before = localStorage.getItem(memoryKey(null, projectId));
  if (before && !localStorage.getItem(mine)) localStorage.setItem(mine, before);
}

export function readMemory(key: string): string {
  return localStorage.getItem(key) ?? '';
}

export function writeMemory(key: string, text: string) {
  try {
    if (text.trim()) localStorage.setItem(key, text.trim());
    else localStorage.removeItem(key);
  } catch {
    throw new Error('Couldn’t save memory on this Mac. Your edits are still here.');
  }
}
