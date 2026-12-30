import { CloudError, type CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudAuthApi, type CloudGrant } from '@qlan-ro/mainframe-client-core/api/cloud-auth';
import { transientCloudFailure } from './transient';

export type SignInAttempt = { code: string; url: string; grant: () => Promise<CloudGrant> };

function pause(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    signal.addEventListener('abort', cancel, { once: true });
  });
}

/** `invalid_response` is an answer cut off on the way. */
const KEEP_WAITING = new Set(['authorization_pending', 'invalid_response']);

export async function startSignIn(transport: CloudTransport, signal: AbortSignal): Promise<SignInAttempt> {
  const auth = createCloudAuthApi(transport);
  const challenge = await auth.start();
  signal.throwIfAborted();
  if (!challenge.userCode || !challenge.deviceCode || new URL(challenge.verificationUri).protocol !== 'https:')
    throw new Error('Invalid sign-in link.');

  async function grant() {
    const deadline = Date.now() + challenge.expiresIn * 1000;
    let interval = Math.max(1, challenge.interval || 5) * 1000;
    while (Date.now() + interval < deadline) {
      await pause(interval, signal);
      try {
        return await auth.poll(challenge.deviceCode);
      } catch (error) {
        const code = error instanceof CloudError ? error.code : '';
        if (code === 'slow_down') interval += 5000;
        else if (!KEEP_WAITING.has(code) && !transientCloudFailure(error)) throw error;
      }
    }
    throw new Error('The code expired. Start sign-in again.');
  }

  return { code: challenge.userCode, url: challenge.verificationUri, grant };
}
