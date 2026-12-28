import { create } from 'zustand';
import {
  CloudError,
  createCloudApi,
  type CloudApi,
  type CloudProfile,
  type CloudRequest,
  type CloudTransport,
} from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudAuthApi } from '@qlan-ro/mainframe-client-core/api/cloud-auth';
import { clearKnownCloud, forgetOtherAccounts, KNOWN_KEY, reloadKnownCloud } from './known';
import { claimNotes, OWNER_KEY, releaseNotes, reloadNotesOwner, useLastOwner } from './notes-owner';
import { forgetNotices } from './notices';
import { relayDevice } from './relay-device';
import { withSharedMembers } from './shared-members';
import { createSession, fromGrant } from './session';
import { loadSession, replaceSession, type StoredSession } from './session-store';
import { startSignIn } from './sign-in';
import { isWorkspace } from '@/lib/daemon/workspace';
import { mfToast } from '@/lib/toast';
import { forgetWorkers } from '@/lib/unsent-shelf';
import { closeTerminalsOf } from '@/store/worker-terminals';

export type Account = { profile: CloudProfile; api: CloudApi; signal: AbortSignal; transport: CloudTransport };
/** `restoring` is true while the keychain is read at launch, before it's known whether anyone is signed in. */
export const useCloudAccount = create<{ account: Account | null; restoring?: boolean }>(() => ({ account: null }));

/** The account whose notes this device shows: the open one, or the last one until the person signs out. */
export const notesOwner = () => useCloudAccount.getState().account?.profile.id ?? useLastOwner.getState().id;
export function useNotesOwner() {
  const open = useCloudAccount((s) => s.account?.profile.id);
  const last = useLastOwner((s) => s.id);
  return open ?? last;
}

const SIGN_OUT_WAIT_MS = 4000;
let active: AbortController | undefined;

/** The Cloud address this build was made for. */
export function cloudOrigin() {
  const configured = (import.meta.env as Record<string, string | undefined>).VITE_MAINFRAME_CLOUD_URL;
  if (!configured) throw new Error('Mainframe Cloud is unavailable in this build.');
  const url = new URL(configured);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === '127.0.0.1'))
    throw new Error('Invalid Cloud address.');
  return url.origin;
}

/** Ends this window's session and leaves the keychain and the saved copy alone. */
function endSession() {
  const old = active;
  active = undefined;
  useCloudAccount.setState({ account: null, restoring: false });
  old?.abort();
}

function forgetSession(origin: string | undefined) {
  const profileId = useCloudAccount.getState().account?.profile.id;
  endSession();
  clearKnownCloud();
  if (profileId) forgetNotices(profileId);
  if (origin) void replaceSession(origin, null);
}

/** The Cloud address, or nothing in a build without one. */
export function configuredOrigin() {
  try {
    return cloudOrigin();
  } catch {
    return undefined;
  }
}

/** Whether this build has a Cloud address. Without one, nothing that needs an account can work. */
export const cloudConfigured = () => configuredOrigin() !== undefined;

/** The person signed out: drafts and terminals on project workers go too and notes are put away. An expired session keeps both. */
function leaveCloud() {
  const owner = useCloudAccount.getState().account?.profile.id;
  forgetSession(configuredOrigin());
  releaseNotes();
  forgetWorkers(isWorkspace, owner);
  closeTerminalsOf(isWorkspace);
}

/** Tells Cloud first, so the session can't be used again, and clears this device whether or not Cloud answers. */
export async function signOutOfCloud() {
  const { account } = useCloudAccount.getState();
  if (account) {
    const told = createCloudAuthApi(account.transport).signOut();
    const waited = new Promise((resolve) => setTimeout(resolve, SIGN_OUT_WAIT_MS));
    await Promise.race([told, waited]).catch(() => undefined);
    if (useCloudAccount.getState().account !== account) return;
  }
  leaveCloud();
}

/** Clears this device only once Cloud has ended the sessions on the others. */
export async function signOutEverywhere() {
  const { account } = useCloudAccount.getState();
  if (!account) return;
  await createCloudAuthApi(account.transport).signOutEverywhere();
  if (useCloudAccount.getState().account === account) leaveCloud();
}

/** Another window deleted the saved copy, which means the person signed out or changed accounts there. */
export function followOtherWindows() {
  const changed = (event: StorageEvent) => {
    if (event.key === OWNER_KEY) return reloadNotesOwner();
    if (event.key !== KNOWN_KEY || event.newValue !== null) return;
    forgetWorkers(isWorkspace, useCloudAccount.getState().account?.profile.id);
    endSession();
    reloadKnownCloud();
  };
  window.addEventListener('storage', changed);
  return () => window.removeEventListener('storage', changed);
}

const outOfReach = () => new TypeError('Couldn’t reach Mainframe Cloud. Check your connection and try again.');

function unreachable(error: unknown): never {
  const timedOut = error instanceof DOMException && error.name === 'TimeoutError';
  throw timedOut || error instanceof TypeError ? outOfReach() : error;
}

/** Null for a refusal without a readable body. A failing proxy or an answer cut short counts as not reaching Cloud. */
async function readAnswer(response: Response): Promise<unknown> {
  const body: unknown = await response
    .json()
    .catch((error: unknown) => (error instanceof SyntaxError ? null : unreachable(error)));
  if (body === null && (response.ok || response.status >= 500)) throw outOfReach();
  return body;
}

/** Whatever waits for a read, such as a message about to be sent, is told within seconds that Cloud doesn't answer. */
const READ_WAIT_MS = 5000;

const limited = (signal: AbortSignal, { method, timeoutMs = READ_WAIT_MS }: CloudRequest) =>
  method === 'GET' ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : signal;

/** Stops waiting, not the work: a session renewal has to finish once it began. */
const until = <T>(signal: AbortSignal, work: Promise<T>) =>
  Promise.race([
    work,
    new Promise<never>((_, reject) => {
      const stop = () => reject(signal.reason);
      if (signal.aborted) stop();
      else signal.addEventListener('abort', stop, { once: true });
    }),
  ]).catch(unreachable);

function transport(origin: string, signal: AbortSignal, token?: string): CloudTransport {
  return async (request) => {
    const { method, path, body } = request;
    const releasing = method === 'POST' && path.endsWith('/access/release');
    if (!releasing) signal.throwIfAborted();
    const url = new URL(path, origin);
    if (url.origin !== origin || !url.pathname.startsWith('/v1/')) throw new Error('Invalid Cloud request.');
    const limit = releasing ? AbortSignal.timeout(4000) : limited(signal, request);
    const response = await fetch(url.href, {
      method,
      signal: limit,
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
    }).catch(unreachable);
    const result = await readAnswer(response);
    signal.throwIfAborted();
    return { status: response.status, body: result };
  };
}

function openAccount(origin: string, stored: StoredSession, controller: AbortController) {
  const { signal } = controller;
  const { refresh } = createCloudAuthApi(transport(origin, signal));
  const session = createSession({ origin, initial: stored, refresh, signal });
  const refused = (error: unknown): never => {
    if (error instanceof CloudError && error.status === 401 && active === controller) forgetSession(origin);
    throw error;
  };
  const authorized: CloudTransport = async (request) => {
    const limit = limited(signal, request);
    const token = await until(limit, session.token().catch(refused));
    const answer = await transport(origin, limit, token)(request);
    if (answer.status !== 401) return answer;
    return transport(origin, limit, await until(limit, session.renew(token).catch(refused)))(request);
  };
  forgetOtherAccounts(stored.profile.id);
  claimNotes(stored.profile.id);
  const account = {
    profile: stored.profile,
    api: withSharedMembers(createCloudApi(authorized, relayDevice)),
    signal,
    transport: authorized,
  };
  useCloudAccount.setState({ account, restoring: false });
}

function reportUnreadable() {
  mfToast.error('Couldn’t read your Mainframe Cloud sign-in', {
    id: 'cloud-session-unreadable',
    description: 'The keychain didn’t allow it. You may still be signed in.',
    action: { label: 'Try again', onClick: () => void restoreCloudSession() },
  });
}

/** Opens the last session from the keychain without asking Cloud, so an offline start stays signed in. */
export async function restoreCloudSession() {
  const origin = configuredOrigin();
  if (!origin || active || useCloudAccount.getState().account) return;
  const controller = new AbortController();
  active = controller;
  useCloudAccount.setState({ restoring: true });
  const stored = await loadSession(origin).catch(() => 'unreadable' as const);
  if (active !== controller) return;
  if (stored === 'unreadable') {
    endSession();
    reportUnreadable();
  } else if (stored) openAccount(origin, stored, controller);
  else endSession();
}

export async function beginCloudSignIn() {
  const origin = cloudOrigin();
  endSession();
  const pending = new AbortController();
  active = pending;
  const { signal } = pending;
  const attempt = await startSignIn(transport(origin, signal), signal);
  const cancel = () => {
    if (active === pending && !useCloudAccount.getState().account) endSession();
  };
  async function finish() {
    const grant = await attempt.grant();
    const signedIn = createCloudApi(transport(origin, signal, grant.accessToken), relayDevice);
    const { id, name } = await signedIn.me();
    signal.throwIfAborted();
    if (!id || !name) throw new Error('Couldn’t verify this account.');
    const stored = fromGrant({ id, name }, grant);
    await replaceSession(origin, stored);
    signal.throwIfAborted();
    openAccount(origin, stored, pending);
  }
  return { code: attempt.code, url: attempt.url, cancel, finish };
}
