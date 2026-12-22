import type { CloudGrant } from '@qlan-ro/mainframe-client-core/api/cloud-auth';
import { exclusively, newestSession, saveSession, type StoredSession } from './session-store';

const EARLY = 60_000;

export function fromGrant(profile: StoredSession['profile'], grant: CloudGrant): StoredSession {
  const { accessToken, refreshToken, expiresIn } = grant;
  if (!accessToken || !refreshToken || !Number.isFinite(expiresIn) || expiresIn <= 0)
    throw new Error('Cloud returned an incomplete session.');
  return { profile, accessToken, refreshToken, accessUntil: Date.now() + expiresIn * 1000 };
}

interface SessionOptions {
  origin: string;
  initial: StoredSession;
  refresh: (refreshToken: string) => Promise<CloudGrant>;
  signal: AbortSignal;
}

export function createSession({ origin, initial, refresh, signal }: SessionOptions) {
  let current = initial;
  const fresh = () => current.accessUntil - EARLY > Date.now();

  /** Cloud ends the session when a refresh secret is used twice, so whoever waited here takes the new one instead. */
  const renew = (rejected: string) =>
    exclusively(async () => {
      signal.throwIfAborted();
      current = await newestSession(origin, current);
      if (current.accessToken !== rejected && fresh()) return current.accessToken;
      const grant = await refresh(current.refreshToken);
      signal.throwIfAborted();
      current = fromGrant(current.profile, grant);
      await saveSession(origin, current);
      return current.accessToken;
    });

  return {
    token: async () => (fresh() ? current.accessToken : renew(current.accessToken)),
    renew,
  };
}
