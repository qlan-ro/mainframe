import { getHost } from '@/lib/host';
import type { Account } from './account';

/**
 * The only place that knows where the Cloud session is kept: its own entry in the OS keychain. A refresh replaces the
 * access token too, so every window and every running copy of the app shares both.
 */
export type StoredSession = {
  profile: Account['profile'];
  accessToken: string;
  accessUntil: number;
  refreshToken: string;
};

const LOCK = 'mf:cloud-session';
let queue: Promise<unknown> = Promise.resolve();

/** Within this copy of the app: its windows, or this one alone where Web Locks are missing. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (navigator.locks) return navigator.locks.request(LOCK, work) as Promise<T>;
  const run = queue.then(work, work);
  queue = run.catch(() => undefined);
  return run;
}

/** Runs one session change at a time across every running copy of the app. Rejects when another one won't finish. */
export function exclusively<T>(work: () => Promise<T>): Promise<T> {
  return inTurn(async () => {
    const release = await getHost().cloudSession.lock();
    try {
      return await work();
    } finally {
      await release().catch(() => undefined);
    }
  });
}

/** For a sign-in or sign-out, whose result stands whatever another copy of the app is doing. */
export function replaceSession(origin: string, session: StoredSession | null) {
  const save = () => saveSession(origin, session);
  return exclusively(save).catch(save);
}

function parse(raw: string | null): StoredSession | null {
  try {
    const value = JSON.parse(raw || 'null') as Partial<StoredSession> | null;
    const complete =
      typeof value?.profile?.id === 'string' &&
      typeof value.profile.name === 'string' &&
      typeof value.accessToken === 'string' &&
      typeof value.accessUntil === 'number' &&
      typeof value.refreshToken === 'string';
    return complete ? (value as StoredSession) : null;
  } catch {
    return null;
  }
}

/** What this window last read or wrote. Anything else in the keychain came from another one. */
let seen: string | null = null;

/** Null when nothing is saved. Rejects when the keychain can't be read, which says nothing about being signed in. */
export async function loadSession(origin: string) {
  const raw = await getHost().cloudSession.get(origin);
  seen = raw;
  return parse(raw);
}

/** Another window's newer session for the same person, or `current`. */
export async function newestSession(origin: string, current: StoredSession) {
  const raw = await getHost().cloudSession.get(origin);
  if (!raw || raw === seen) return current;
  seen = raw;
  const stored = parse(raw);
  return stored?.profile.id === current.profile.id ? stored : current;
}

/** A failed write costs the next launch a sign-in. This window keeps working from memory. */
export async function saveSession(origin: string, session: StoredSession | null) {
  const raw = session && JSON.stringify(session);
  const { cloudSession } = getHost();
  try {
    await (raw ? cloudSession.set(origin, raw) : cloudSession.delete(origin));
    seen = raw;
  } catch {
    console.warn('[cloud/session-store] could not update the keychain');
  }
}
