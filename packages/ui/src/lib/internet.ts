/**
 * Whether this computer has internet, asked when a worker is lost: it says whose problem that is. A Wi-Fi without
 * internet still counts as connected for the browser, so the site the app gets its updates from is asked too.
 */
import { useSyncExternalStore } from 'react';

const URL = 'https://github.com/robots.txt';
const WAIT_MS = 5000;
const AGAIN_MS = 15_000;

let online = true;
let asking: Promise<boolean> | undefined;
let again: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function set(next: boolean): boolean {
  clearTimeout(again);
  if (!next) again = setTimeout(() => void checkInternet(), AGAIN_MS);
  if (next !== online) {
    online = next;
    listeners.forEach((listener) => listener());
  }
  return next;
}

async function ask(): Promise<boolean> {
  if (!navigator.onLine) return false;
  try {
    const signal = AbortSignal.timeout(WAIT_MS);
    await fetch(URL, { method: 'HEAD', mode: 'no-cors', credentials: 'omit', cache: 'no-store', signal });
    return true;
  } catch {
    return false;
  }
}

/** Keeps asking by itself while there is none. */
export function checkInternet(): Promise<boolean> {
  asking ??= ask()
    .then(set)
    .finally(() => (asking = undefined));
  return asking;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const useHasInternet = (): boolean => useSyncExternalStore(subscribe, () => online);
