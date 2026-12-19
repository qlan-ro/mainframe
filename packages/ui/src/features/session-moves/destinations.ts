/**
 * Requests to a move's destination without switching to it: a paired personal
 * worker or This Mac through its pairing, a project workspace through a fresh
 * access ticket released when done. Nothing here pairs, signs in or falls back.
 */
import { createCloudWorkersApi, type CloudWorker } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import type { ClientFetch } from '@qlan-ro/mainframe-client-core/api/http-port';
import { createSessionMovesApi } from '@qlan-ro/mainframe-client-core/api/session-moves';
import type { AdapterInfo, DaemonTarget, Project } from '@qlan-ro/mainframe-types';
import { daemonTarget } from '../daemon/use-daemon-registry';
import type { Account } from '../cloud/account';
import { projectAccess } from '../cloud/workspace';
import { isWorkspace, obtain, release, workspaceOrigin } from '../project-workers/workspace-access';
import type { DestinationPort } from './move-flow';

export interface MoveDestination {
  /** Opaque link id: a paired worker's id, `local`, or `workspace:<workspaceId>`. */
  id: string;
  label: string;
  grant?: { worker: CloudWorker; account: Account };
}

export interface DestinationClient {
  id: string;
  label: string;
  target: DaemonTarget;
  moves: DestinationPort;
  projects(): Promise<Project[]>;
  adapters(): Promise<AdapterInfo[]>;
  close(): void;
}

const TIMEOUT_MS = 120_000;

function fetcher(label: string): ClientFetch {
  return async (url, init) => {
    try {
      return await fetch(url, {
        ...(init as RequestInit),
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new Error(`${label} is offline or unreachable.`);
    }
  };
}

async function workspaceTarget(dest: MoveDestination) {
  const grant = dest.grant;
  if (!grant?.worker.workspaceId || 'workspace:' + grant.worker.workspaceId !== dest.id)
    throw new Error('Refresh this project and choose the worker again.');
  const api = createCloudWorkersApi(grant.account.transport, grant.worker.projectId);
  const access = await obtain(api, grant.worker);
  const target: DaemonTarget = {
    id: dest.id,
    kind: 'remote',
    label: grant.worker.name,
    baseUrl: workspaceOrigin(access.workspaceId),
    token: access.ticket,
  };
  return { target, close: () => release(api, grant.worker, access) };
}

async function personalTarget(dest: MoveDestination) {
  const target = await daemonTarget(dest.id);
  if (!target) throw new Error(dest.id === 'local' ? 'This Mac isn’t reachable from here.' : 'Pair this worker again.');
  if (target.kind === 'remote' && !target.token) throw new Error(`Pair ${dest.label} again to use it.`);
  return { target, close: () => undefined };
}

export async function connectDestination(dest: MoveDestination): Promise<DestinationClient> {
  const { target, close } = isWorkspace(dest.id) ? await workspaceTarget(dest) : await personalTarget(dest);
  const http = createHttpClient(
    { getBaseUrl: () => target.baseUrl, getToken: () => target.token },
    fetcher(dest.label),
  );
  const base = http.apiBase();
  return {
    id: dest.id,
    label: dest.label,
    target,
    moves: createSessionMovesApi(http, 0),
    projects: () => http.request<Project[]>('GET', `${base}/api/projects`),
    adapters: () => http.request<AdapterInfo[]>('GET', `${base}/api/adapters`),
    close,
  };
}

/** The destination a committed link names, with the grant a workspace needs. */
export async function linkDestination(workerId: string, localId: string, label: string): Promise<MoveDestination> {
  if (!isWorkspace(workerId)) return { id: workerId, label };
  const access = projectAccess(localId);
  if (!access) throw new Error('Sign in to this project to open its workspace.');
  const workers = await createCloudWorkersApi(access.account.transport, access.project.id).list();
  const worker = workers.find((w) => !w.retiredAt && 'workspace:' + w.workspaceId === workerId);
  if (!worker) throw new Error('You no longer have access to that project worker.');
  return { id: workerId, label: worker.name, grant: { worker, account: access.account } };
}
