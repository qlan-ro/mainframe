import { isWorkspace } from '@/lib/daemon/workspace';
import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import {
  createCloudWorkersApi,
  type CloudWorker,
  type CloudWorkerAccess,
  type CloudWorkersApi,
} from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { transientCloudFailure } from '../cloud/transient';
import { rememberWorkspace, type KnownWorker } from './known-workspaces';
import { WorkerChanged, workerFailure, type WorkerFailure } from './worker-state';
import { getActiveDaemon, subscribeActiveDaemon, updateActiveDaemonToken } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { forgetWorkers } from '@/lib/unsent-shelf';
import { closeTerminalsOf } from '@/store/worker-terminals';
import type { Account } from '../cloud/account';

type Auth = Pick<Account, 'transport' | 'signal'>;
type Switch = (target: DaemonTarget) => Promise<void>;
type Lease = {
  api: CloudWorkersApi;
  worker: CloudWorker;
  access: CloudWorkerAccess;
  account: Auth;
  previous: DaemonTarget;
  change: Switch;
  id: string;
};
let current: Lease | undefined;
export { isWorkspace } from '@/lib/daemon/workspace';
export const liveWorkspace = (id: string) => (current?.id === id ? current.worker : undefined);
/** The worker an open project worker was entered from. */
export const openedFrom = (id: string) => (current?.id === id ? current.previous : undefined);

export function workspaceOrigin(id: string) {
  if (!/^[a-zA-Z0-9_-]{1,30}$/.test(id)) throw new Error('Invalid project workspace.');
  const env = import.meta.env as Record<string, string | undefined>;
  if (
    import.meta.env.MODE === 'development' &&
    location.hostname === 'localhost' &&
    env.VITE_MAINFRAME_TEST_WORKSPACES
  ) {
    const port = (JSON.parse(env.VITE_MAINFRAME_TEST_WORKSPACES) as Record<string, number>)[id];
    if (port !== undefined && Number.isInteger(port) && port > 1024 && port < 65536) return 'http://127.0.0.1:' + port;
  }
  const domain = env.VITE_MAINFRAME_WORKER_DOMAIN;
  if (!domain || !/^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(domain))
    throw new Error('This build has no project worker service.');
  const label = Array.from(new TextEncoder().encode(id), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return 'https://' + label + '.' + domain;
}

/** Ends the connections this ticket opened too, unless another one `renewed` it. */
export function release(api: CloudWorkersApi, worker: KnownWorker, access: CloudWorkerAccess, renewed = false) {
  void api.release(worker.id, access.ticket, renewed).catch(() => undefined);
}

/** Rechecks, with Cloud, that this member still holds the open workspace's grant. */
export async function confirmWorkspaceGrant(id: string) {
  const lease = current;
  if (!lease || lease.id !== id || getActiveDaemon().id !== id) throw new Error('Open the project worker again.');
  const fresh = await lease.api.get(lease.worker.id);
  const expires = Date.parse(lease.access.expiresAt) - Date.now();
  if (
    current !== lease ||
    getActiveDaemon().id !== id ||
    fresh.retiredAt ||
    fresh.workspaceId !== lease.worker.workspaceId ||
    !(expires > 10000)
  )
    throw new Error('Your access to this project worker changed.');
}

export async function obtain(api: CloudWorkersApi, worker: KnownWorker, renews?: CloudWorkerAccess) {
  const access = await api.access(worker.id, renews?.ticket);
  const remaining = Date.parse(access.expiresAt) - Date.now();
  if (access.workspaceId !== worker.workspaceId || !access.ticket || !Number.isFinite(remaining) || remaining < 10000) {
    release(api, worker, access);
    throw new WorkerChanged('Workspace access changed.');
  }
  return access;
}

const RETRY = [2000, 5000, 10000];
const LEAVE_BEFORE = 5000;
const left = (access: CloudWorkerAccess) => Date.parse(access.expiresAt) - Date.now();

/** Cloud could not answer: the current ticket still holds until it expires. */
const changed = (fresh: CloudWorker, worker: CloudWorker) =>
  Boolean(fresh.retiredAt) ||
  fresh.id !== worker.id ||
  fresh.projectId !== worker.projectId ||
  fresh.workspaceId !== worker.workspaceId;

function monitor(lease: Lease) {
  const { id, worker, api, account, previous, change } = lease;
  let timer: ReturnType<typeof setTimeout>;
  let deadline: ReturnType<typeof setTimeout>;
  let failures = 0;
  function stop() {
    if (current !== lease) return;
    current = undefined;
    clearTimeout(timer);
    clearTimeout(deadline);
    unsubscribe();
    account.signal.removeEventListener('abort', stop);
    release(api, worker, lease.access);
    if (getActiveDaemon().id === id) void change(previous);
  }
  /** Access is over, not only this visit: nothing written there can be sent, and no tab leads to its terminals. */
  function end() {
    if (current !== lease) return;
    stop();
    const gone = (workerId: string) => workerId === id;
    forgetWorkers(gone);
    closeTerminalsOf(gone);
    mfToast.info('You no longer have access to ' + worker.name, {
      description: 'Your sessions there are no longer available. You’re back on ' + previous.label + '.',
    });
  }
  const arm = () => {
    clearTimeout(deadline);
    deadline = setTimeout(stop, Math.max(0, left(lease.access) - LEAVE_BEFORE));
  };
  const unsubscribe = subscribeActiveDaemon((active) => {
    if (active.id !== id) stop();
  });
  account.signal.addEventListener('abort', stop, { once: true });
  async function renew() {
    const old = lease.access;
    const access = await obtain(api, worker, old);
    if (current !== lease) return release(api, worker, access);
    lease.access = access;
    arm();
    updateActiveDaemonToken(id, access.ticket);
    release(api, worker, old, true);
  }
  async function check() {
    try {
      const fresh = await api.get(worker.id);
      if (current !== lease) return;
      if (changed(fresh, worker)) return end();
      if (left(lease.access) < 60000) await renew();
      failures = 0;
      timer = setTimeout(() => void check(), 10000);
    } catch (error) {
      if (current !== lease) return;
      if (!transientCloudFailure(error)) return end();
      timer = setTimeout(() => void check(), RETRY[Math.min(failures++, RETRY.length - 1)]);
    }
  }
  arm();
  timer = setTimeout(() => void check(), 10000);
  return stop;
}

const OPEN_FAILURE: Record<WorkerFailure, string> = {
  denied: 'You no longer have access to this project worker.',
  changed: 'This project worker changed. Refresh the project and choose it again.',
  rejected: 'Couldn’t open your workspace on this project worker. Try again.',
  uncertain:
    'Couldn’t reach this project worker. Check your connection and try again. If you got access recently, ask the project’s owner whether your workspace has been started on the server.',
};

const openFailed = (error: unknown) => new Error(OPEN_FAILURE[workerFailure(error)]);

export async function connectWorkspace(worker: CloudWorker, account: Auth, change: Switch) {
  const previous = getActiveDaemon();
  if (!worker.workspaceId || worker.retiredAt || isWorkspace(previous.id))
    throw new Error('Choose a project worker from your personal workspace.');
  const baseUrl = workspaceOrigin(worker.workspaceId);
  const api = createCloudWorkersApi(account.transport, worker.projectId);
  const access = await obtain(api, worker).catch((error: unknown) => {
    throw openFailed(error);
  });
  const id = 'workspace:' + access.workspaceId;
  let stop: (() => void) | undefined;
  try {
    const health = await fetch(baseUrl + '/health', {
      headers: { Authorization: 'Bearer ' + access.ticket },
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.any([account.signal, AbortSignal.timeout(8000)]),
    });
    if (health.status === 401 || health.status === 403) throw new WorkerChanged('Workspace refused access.');
    if (!health.ok || ((await health.json()) as { status: string }).status !== 'ok')
      throw new Error('Worker unavailable');
    if (previous !== getActiveDaemon() || account.signal.aborted || current)
      throw new Error('The active worker changed');
    current = { api, worker, account, access, previous, id, change };
    stop = monitor(current);
    await change({ id, kind: 'remote', baseUrl, label: worker.name, token: access.ticket });
    if (getActiveDaemon().id !== id) throw new Error('Worker changed');
    rememberWorkspace(worker);
  } catch (error) {
    if (stop) stop();
    else release(api, worker, access);
    throw openFailed(error);
  }
}
