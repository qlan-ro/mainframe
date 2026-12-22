import { relayDevice } from './relay-device';
import { create } from 'zustand';
import {
  CloudError,
  createCloudApi,
  cloudRequester,
  type CloudApi,
  type CloudProfile,
  type CloudTransport,
} from '@qlan-ro/mainframe-client-core/api/cloud';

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
export function signOutOfCloud() {
  const old = active;
  active = undefined;
  clearTimeout(expiry);
  useCloudAccount.setState({ account: null });
  old?.abort();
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
    if (response.status === 401 && active?.signal === signal) signOutOfCloud();
    return { status: response.status, body: result };
  };
}

type Challenge = { userCode: string; verificationUri: string; deviceCode: string; interval: number; expiresIn: number };
type Grant = { accessToken: string; expiresIn: number };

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

async function waitForGrant(origin: string, signal: AbortSignal, challenge: Challenge) {
  const request = cloudRequester(transport(origin, signal));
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

export async function beginCloudSignIn() {
  const origin = endpoint();
  signOutOfCloud();
  const pending = new AbortController();
  active = pending;
  const { signal } = pending;
  const challenge = await cloudRequester(transport(origin, signal))<Challenge>('/v1/auth/device', 'POST');
  signal.throwIfAborted();
  if (!challenge.userCode || !challenge.deviceCode || new URL(challenge.verificationUri).protocol !== 'https:')
    throw new Error('Invalid sign-in link.');
  const cancel = () => {
    if (active === pending && !useCloudAccount.getState().account) signOutOfCloud();
  };
  async function finish() {
    const { accessToken, expiresIn } = await waitForGrant(origin, signal, challenge);
    if (!accessToken || !Number.isFinite(expiresIn) || expiresIn <= 0) throw new Error('Sign-in expired.');
    const connection = transport(origin, signal, accessToken);
    const api = createCloudApi(connection, relayDevice);
    const profile = await api.me();
    signal.throwIfAborted();
    if (!profile.id || !profile.name) throw new Error('Couldn’t verify this account.');
    expiry = setTimeout(signOutOfCloud, Math.min(expiresIn * 1000, 2147483647));
    useCloudAccount.setState({ account: { profile, api, signal, transport: connection } });
  }
  return { code: challenge.userCode, url: challenge.verificationUri, cancel, finish };
}
