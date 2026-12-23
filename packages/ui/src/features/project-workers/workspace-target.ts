/** Requests to a project worker this person opened before, without making it the active one. */
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudWorkersApi, type CloudWorkerAccess } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import { useCloudAccount, type Account } from '../cloud/account';
import { forgetWorkspace, knownWorkspace, type KnownWorker } from './known-workspaces';
import { WorkerChanged } from './worker-state';
import { obtain, workspaceOrigin } from './workspace-access';

const RENEW_BEFORE = 60_000;
type Held = { account: Account; access: Promise<CloudWorkerAccess> };
const tickets = new Map<string, Held>();

const left = ({ expiresAt }: CloudWorkerAccess) => Date.parse(expiresAt) - Date.now();
const gone = (error: unknown) =>
  error instanceof WorkerChanged || (error instanceof CloudError && error.status === 404);

/** One ticket serves every request until it is about to expire. */
async function ticketFor(id: string, worker: KnownWorker, account: Account): Promise<string> {
  const held = tickets.get(id);
  const access = held?.account === account ? await held.access.catch(() => undefined) : undefined;
  if (access && left(access) > RENEW_BEFORE) return access.ticket;
  if (tickets.get(id) !== held) return ticketFor(id, worker, account);
  const next = obtain(createCloudWorkersApi(account.transport, worker.projectId), worker);
  tickets.set(id, { account, access: next });
  try {
    return (await next).ticket;
  } catch (error) {
    if (tickets.get(id)?.access === next) tickets.delete(id);
    throw error;
  }
}

/** The worker refused the ticket, so the next request asks for another. */
export const dropTicket = (id: string) => void tickets.delete(id);

/** `undefined` when the worker isn't one this person can open. Rejects when Cloud or the worker can't be asked now. */
export async function workspaceTarget(id: string): Promise<DaemonTarget | undefined> {
  const worker = knownWorkspace(id);
  const { account } = useCloudAccount.getState();
  if (!worker?.workspaceId) return undefined;
  if (!account) throw new Error('Mainframe Cloud isn’t signed in yet.');
  const baseUrl = workspaceOrigin(worker.workspaceId);
  try {
    return { id, kind: 'remote', baseUrl, label: worker.name, token: await ticketFor(id, worker, account) };
  } catch (error) {
    if (!gone(error)) throw error;
    forgetWorkspace(id);
    return undefined;
  }
}
