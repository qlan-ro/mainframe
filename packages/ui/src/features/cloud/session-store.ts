import { getHost } from '@/lib/host';
import type { Account } from './account';

/**
 * The only place that knows where the Cloud session is kept: the OS keyring, through the commands that already hold
 * worker tokens, under an id no worker uses. A refresh replaces the access token too, so windows share both.
 */
export type StoredSession = {
  profile: Account['profile'];
  accessToken: string;
  accessUntil: number;
  refreshToken: string;
};

const LOCK = 'mf:cloud-session';
let queue: Promise<unknown> = Promise.resolve();

/** Runs one session change at a time across windows, or within this one where Web Locks are missing. */
export function exclusively<T>(work: () => Promise<T>): Promise<T> {
  if (navigator.locks) return navigator.locks.request(LOCK, work) as Promise<T>;
  const run = queue.then(work, work);
  queue = run.catch(() => undefined);
  return run;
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

const id = (origin: string) => 'mainframe-cloud:' + origin;
/** What this window last read or wrote. Anything else in the keyring came from another window. */
let seen: string | null = null;

export async function loadSession(origin: string) {
  const raw = await getHost().daemons.getToken(id(origin));
  seen = raw;
  return parse(raw);
}

/** Another window's newer session for the same person, or `current`. */
export async function newestSession(origin: string, current: StoredSession) {
  const raw = await getHost().daemons.getToken(id(origin));
  if (!raw || raw === seen) return current;
  seen = raw;
  const stored = parse(raw);
  return stored?.profile.id === current.profile.id ? stored : current;
}

/** A failed write costs the next launch a sign-in. This window keeps working from memory. */
export async function saveSession(origin: string, session: StoredSession | null) {
  const raw = session ? JSON.stringify(session) : '';
  try {
    await getHost().daemons.setToken(id(origin), raw);
    seen = raw;
  } catch {
    console.warn('[cloud/session-store] could not update the keyring');
  }
}
