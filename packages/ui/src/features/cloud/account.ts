import { create } from 'zustand';
import {
  createCloudApi,
  type CloudApi,
  type CloudProfile,
  type CloudTransport,
} from '@qlan-ro/mainframe-client-core/api/cloud';
import { clearKnownCloud, forgetOtherAccounts } from './known';
import { startSignIn } from './sign-in';

export type Account = { profile: CloudProfile; api: CloudApi; signal: AbortSignal; transport: CloudTransport };
export const useCloudAccount = create<{ account: Account | null }>(() => ({ account: null }));
let active: AbortController | undefined;
let expiry: ReturnType<typeof setTimeout> | undefined;

function endpoint() {
  const configured = (import.meta.env as Record<string, string | undefined>).VITE_MAINFRAME_CLOUD_URL;
  if (!configured) throw new Error('Mainframe Cloud is unavailable in this build.');
  const url = new URL(configured);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === '127.0.0.1'))
    throw new Error('Invalid Cloud address.');
  return url.origin;
}

/** Ends the session and keeps the saved copy, for a sign-in that ran out rather than a person signing out. */
function endSession() {
  const old = active;
  active = undefined;
  clearTimeout(expiry);
  useCloudAccount.setState({ account: null });
  old?.abort();
}

export function signOutOfCloud() {
  endSession();
  clearKnownCloud();
}

function transport(origin: string, signal: AbortSignal, token?: string): CloudTransport {
  return async ({ method, path, body }) => {
    const releasing = method === 'POST' && path.endsWith('/access/release');
    if (!releasing) signal.throwIfAborted();
    const url = new URL(path, origin);
    if (url.origin !== origin || !url.pathname.startsWith('/v1/')) throw new Error('Invalid Cloud request.');
    const response = await fetch(url.href, {
      method,
      signal: releasing ? AbortSignal.timeout(4000) : signal,
      keepalive: releasing,
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const result: unknown = await response.json().catch(() => null);
    signal.throwIfAborted();
    if (response.status === 401 && active?.signal === signal) (token ? signOutOfCloud : endSession)();
    return { status: response.status, body: result };
  };
}

export async function beginCloudSignIn() {
  const origin = endpoint();
  endSession();
  const pending = new AbortController();
  active = pending;
  const { signal } = pending;
  const attempt = await startSignIn(transport(origin, signal), signal);
  const cancel = () => {
    if (active === pending && !useCloudAccount.getState().account) endSession();
  };
  async function finish() {
    const { accessToken, expiresIn } = await attempt.grant();
    if (!accessToken || !Number.isFinite(expiresIn) || expiresIn <= 0) throw new Error('Sign-in expired.');
    const connection = transport(origin, signal, accessToken);
    const api = createCloudApi(connection);
    const profile = await api.me();
    signal.throwIfAborted();
    if (!profile.id) throw new Error('Couldn’t verify this account.');
    expiry = setTimeout(endSession, Math.min(expiresIn * 1000, 2147483647));
    forgetOtherAccounts(profile.id);
    useCloudAccount.setState({ account: { profile, api, signal, transport: connection } });
  }
  return { code: attempt.code, url: attempt.url, cancel, finish };
}
