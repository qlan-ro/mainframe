import { create } from 'zustand';
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudChallenge } from '@qlan-ro/mainframe-client-core/api/cloud-auth';
import { errorText } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';
import { adoptGrant, cloudOrigin, restoreCloudAccount } from './account';
import { ensureLive, httpsOrigin } from './https';
import { setInvitationLink, useInvitationLink } from './invitation';
import { isTransient, pause } from './retry';
import { anonymousAuth } from './session';
import { forget, load, save, type SavedChallenge } from './vault';

type SignIn = { status: 'idle' | 'starting' | 'waiting' | 'failed'; code: string; url: string; error: string };

const IDLE: SignIn = { status: 'idle', code: '', url: '', error: '' };
const EXPIRED = 'The code expired. Start sign-in again.';

/** Outlives the screen that started it: the person leaves the app to enter the code. */
export const useCloudSignIn = create<SignIn>(() => IDLE);
let attempt: AbortController | undefined;

async function waitForGrant({ origin, challenge, deadline }: SavedChallenge, signal: AbortSignal) {
  let interval = Math.max(1, challenge.interval || 5) * 1000;
  while (Date.now() + interval < deadline) {
    await pause(interval, signal);
    try {
      return await anonymousAuth(origin, signal).poll(challenge.deviceCode);
    } catch (error) {
      ensureLive(signal);
      const code = error instanceof CloudError ? error.code : '';
      if (code === 'slow_down') interval += 5000;
      else if (code === 'expired_token') throw new Error(EXPIRED);
      else if (code !== 'authorization_pending' && !isTransient(error)) throw error;
    }
  }
  throw new Error(EXPIRED);
}

function validChallenge(challenge: CloudChallenge) {
  return Boolean(challenge.userCode && challenge.deviceCode && httpsOrigin(challenge.verificationUri));
}

async function requestChallenge(origin: string, signal: AbortSignal): Promise<SavedChallenge> {
  const challenge = await anonymousAuth(origin, signal).start();
  ensureLive(signal);
  if (!validChallenge(challenge)) throw new Error('Invalid sign-in link.');
  const invitation = useInvitationLink.getState().link ?? undefined;
  const pending = { origin, challenge, deadline: Date.now() + challenge.expiresIn * 1000, invitation };
  await save('cloud_sign_in', pending);
  return pending;
}

async function run(resumed?: SavedChallenge) {
  attempt?.abort();
  const own = new AbortController();
  attempt = own;
  const update = (next: SignIn) => attempt === own && useCloudSignIn.setState(next);
  update({ ...IDLE, status: 'starting' });
  try {
    const origin = cloudOrigin();
    if (!origin) throw new Error('Mainframe Cloud is unavailable in this build.');
    const pending = resumed ?? (await requestChallenge(origin, own.signal));
    ensureLive(own.signal);
    update({ ...IDLE, status: 'waiting', code: pending.challenge.userCode, url: pending.challenge.verificationUri });
    const grant = await waitForGrant(pending, own.signal);
    void forget('cloud_sign_in');
    await adoptGrant(origin, grant, own.signal);
    update(IDLE);
  } catch (error) {
    if (attempt !== own) return;
    void forget('cloud_sign_in');
    update({ ...IDLE, status: 'failed', error: errorText(error, 'Couldn’t sign in. Try again.') });
  }
}

export const startCloudSignIn = () => run();

export function cancelCloudSignIn() {
  const own = attempt;
  attempt = undefined;
  useCloudSignIn.setState(IDLE);
  void forget('cloud_sign_in');
  own?.abort();
}

/**
 * Call once at launch. iOS may have closed the app while the person was entering the code, so the invitation
 * they were answering comes back too. True when someone is signed in or signing in.
 */
export async function restoreCloud() {
  if (await restoreCloudAccount()) return true;
  const origin = cloudOrigin();
  const pending = origin ? await load('cloud_sign_in', origin) : null;
  if (!pending || attempt) return Boolean(attempt);
  if (pending.invitation && !useInvitationLink.getState().link) setInvitationLink(pending.invitation);
  void run(pending);
  return true;
}
