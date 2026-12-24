import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudGrant } from '@qlan-ro/mainframe-client-core/api/cloud-auth';
import { exclusively, newestSession, saveSession, type StoredSession } from './session-store';

const EARLY = 60_000;

export function fromGrant(profile: StoredSession['profile'], grant: CloudGrant): StoredSession {
  const { accessToken, refreshToken, expiresIn } = grant;
  if (!accessToken || !refreshToken || !Number.isFinite(expiresIn) || expiresIn <= 0)
    throw new Error('Cloud returned an incomplete session.');
  return { profile, accessToken, refreshToken, accessUntil: Date.now() + expiresIn * 1000 };
}

/** Cloud may have renewed the session without its answer arriving. */
const answerLost = (error: unknown) =>
  !(error instanceof CloudError) || (error.status < 300 && error.code === 'invalid_response');

interface SessionOptions {
  origin: string;
  initial: StoredSession;
  refresh: (refreshToken: string) => Promise<CloudGrant>;
  signal: AbortSignal;
}

export function createSession({ origin, initial, refresh, signal }: SessionOptions) {
  let current = initial;
  const fresh = () => current.accessUntil - EARLY > Date.now();

  /** Cloud accepts a spent refresh secret once more for a minute, so a lost answer is asked for again right away. */
  const grant = () =>
    refresh(current.refreshToken).catch((error: unknown) => {
      signal.throwIfAborted();
      if (!answerLost(error)) throw error;
      return refresh(current.refreshToken);
    });

  /** Cloud ends the session when a refresh secret is used twice, so whoever waited here takes the new one instead. */
  const renew = (rejected: string) =>
    exclusively(async () => {
      signal.throwIfAborted();
      current = await newestSession(origin, current);
      if (current.accessToken !== rejected && fresh()) return current.accessToken;
      const granted = await grant();
      signal.throwIfAborted();
      current = fromGrant(current.profile, granted);
      await saveSession(origin, current);
      return current.accessToken;
    });

  return {
    token: async () => (fresh() ? current.accessToken : renew(current.accessToken)),
    renew,
  };
}
