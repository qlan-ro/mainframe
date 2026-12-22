import { CloudError, cloudRequester, type CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';

/** The sign-in protocol, and the only file that knows it. `account.ts` needs nothing beyond these two shapes. */
export type Grant = { accessToken: string; expiresIn: number };
export type SignInAttempt = { code: string; url: string; grant: () => Promise<Grant> };

type Challenge = { userCode: string; verificationUri: string; deviceCode: string; interval: number; expiresIn: number };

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

async function waitForGrant(transport: CloudTransport, signal: AbortSignal, challenge: Challenge) {
  const request = cloudRequester(transport);
  const deadline = Date.now() + challenge.expiresIn * 1000;
  let interval = Math.max(1, challenge.interval || 5) * 1000;
  while (Date.now() + interval < deadline) {
    await pause(interval, signal);
    try {
      return await request<Grant>('/v1/auth/token', 'POST', { deviceCode: challenge.deviceCode });
    } catch (error) {
      if (!(error instanceof CloudError)) throw error;
      if (error.code === 'slow_down') interval += 5000;
      else if (error.code !== 'authorization_pending') throw error;
    }
  }
  throw new Error('The code expired. Start sign-in again.');
}

export async function startSignIn(transport: CloudTransport, signal: AbortSignal): Promise<SignInAttempt> {
  const challenge = await cloudRequester(transport)<Challenge>('/v1/auth/device', 'POST');
  signal.throwIfAborted();
  if (!challenge.userCode || !challenge.deviceCode || new URL(challenge.verificationUri).protocol !== 'https:')
    throw new Error('Invalid sign-in link.');
  return {
    code: challenge.userCode,
    url: challenge.verificationUri,
    grant: () => waitForGrant(transport, signal, challenge),
  };
}
