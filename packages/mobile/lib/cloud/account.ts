import { create } from 'zustand';
import {
  createCloudApi,
  type CloudApi,
  type CloudProfile,
  type CloudTransport,
} from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudGrant } from '@qlan-ro/mainframe-client-core/api/cloud-auth';
import { httpsOrigin } from './https';
import { isTransient, pause } from './retry';
import { accessFrom, CloudSession } from './session';
import { forget, load, save, type SavedSession } from './vault';

export type Account = { profile: CloudProfile; api: CloudApi; signal: AbortSignal; transport: CloudTransport };

/** `ended` is set when Cloud, not the person, closed the session. */
export const useCloudAccount = create<{ account: Account | null; restoring: boolean; ended: boolean }>(() => ({
  account: null,
  restoring: false,
  ended: false,
}));

const PROFILE_RETRY = 5000;
let active: CloudSession | undefined;
let signingOut: CloudSession | undefined;

export function cloudOrigin() {
  return httpsOrigin(process.env.EXPO_PUBLIC_MAINFRAME_CLOUD_URL);
}

function clear(ended: boolean) {
  const session = active;
  active = undefined;
  void forget('cloud_session');
  useCloudAccount.setState({ account: null, restoring: false, ended });
  session?.close();
  return session;
}

function open(saved: SavedSession, grant?: CloudGrant) {
  const { origin } = saved;
  const session: CloudSession = new CloudSession(
    origin,
    saved.refreshToken,
    {
      rotated: async (refreshToken) => {
        if (active !== session) return;
        saved.refreshToken = refreshToken;
        await save('cloud_session', saved);
      },
      ended: () => active === session && clear(signingOut !== session),
    },
    grant && accessFrom(grant),
  );
  active = session;
  return session;
}

function show(session: CloudSession, profile: CloudProfile) {
  const { transport, signal } = session;
  const account = { profile, api: createCloudApi(transport), signal, transport };
  useCloudAccount.setState({ account, restoring: false, ended: false });
}

/** Cloud issued the session already, so a lost reply here is retried rather than starting sign-in again. */
async function readProfile(session: CloudSession) {
  const api = createCloudApi(session.transport);
  for (;;) {
    try {
      return await api.me();
    } catch (error) {
      if (session.signal.aborted || !isTransient(error)) throw error;
      await pause(PROFILE_RETRY, session.signal);
    }
  }
}

async function identify(session: CloudSession, saved: SavedSession) {
  try {
    const { id, name } = await readProfile(session);
    if (!id) throw new Error('Couldn’t verify this account.');
    if (active !== session) return;
    saved.profile = { id, name };
    void save('cloud_session', saved);
    show(session, saved.profile);
  } catch (error) {
    if (active === session) void signOutOfCloud();
    throw error;
  }
}

export async function adoptGrant(origin: string, grant: CloudGrant, cancelled: AbortSignal) {
  const { refreshToken, refreshExpiresIn } = grant;
  const saved: SavedSession = { origin, refreshToken, expiresAt: Date.now() + refreshExpiresIn * 1000 };
  const session = open(saved, grant);
  const cancel = () => active === session && void signOutOfCloud();
  cancelled.addEventListener('abort', cancel);
  try {
    if (cancelled.aborted) return cancel();
    await save('cloud_session', saved);
    await identify(session, saved);
  } finally {
    cancelled.removeEventListener('abort', cancel);
  }
}

/** Brings the last session back without waiting for the network. True when someone is signed in. */
export async function restoreCloudAccount() {
  const origin = cloudOrigin();
  if (!origin || active) return Boolean(active);
  useCloudAccount.setState({ restoring: true });
  const saved = await load('cloud_session', origin);
  if (!saved || active) {
    useCloudAccount.setState({ restoring: false });
    return Boolean(active);
  }
  const session = open(saved);
  if (saved.profile) show(session, saved.profile);
  else void identify(session, saved).catch(() => {});
  return true;
}

/** Signs out here at once. Resolves false when Cloud could not be told. */
export async function signOutOfCloud(onFailure?: (retry: () => void) => void) {
  const session = clear(false);
  async function notifyCloud(): Promise<boolean> {
    try {
      await session?.revoke();
      return true;
    } catch {
      onFailure?.(() => void notifyCloud());
      return false;
    }
  }
  return notifyCloud();
}

/** Signs out here only once Cloud confirms every device is out. */
export async function signOutEverywhere() {
  const session = active;
  if (!session) return;
  signingOut = session;
  try {
    await session.revoke(true);
    if (active === session) clear(false);
  } finally {
    if (signingOut === session) signingOut = undefined;
  }
}
