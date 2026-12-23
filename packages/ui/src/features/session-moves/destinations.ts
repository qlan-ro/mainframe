/**
 * Requests to a move's destination without switching to it: a paired personal
 * worker or This Mac through its pairing, a project workspace through a fresh
 * access ticket released when done. Nothing here pairs, signs in or falls back.
 */
import { createCloudWorkersApi, type CloudWorker } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { createRelayDevice, type RelayDevice } from '@qlan-ro/mainframe-client-core/api/cloud-relay-device';
import { createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import type { ClientFetch } from '@qlan-ro/mainframe-client-core/api/http-port';
import {
  createMoveTransferApi,
  createSessionMovesApi,
  type SessionMovesApi,
} from '@qlan-ro/mainframe-client-core/api/session-moves';
import type { AdapterInfo, DaemonTarget, Project } from '@qlan-ro/mainframe-types';
import { daemonTarget } from '../daemon/use-daemon-registry';
import type { Account } from '../cloud/account';
import { projectAccess } from '../cloud/workspace';
import { isWorkspace, obtain, release, workspaceOrigin } from '../project-workers/workspace-access';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import type { TransferPort } from './move-flow';
import { handoffClient, type HandoffClient } from './person-transfer';
import { isWorkerLink, resolveWorker, workerLink } from './worker-identity';

export interface MoveDestination {
  /** Opaque link id: a paired worker's id, `local`, or `workspace:<workspaceId>`. */
  id: string;
  label: string;
  grant?: { worker: CloudWorker; account: Account };
}

export interface DestinationClient {
  id: string;
  /** What a move link stores: `worker:<id>` for a personal worker, else the workspace id. */
  linkId: string;
  label: string;
  target: DaemonTarget;
  handoffs: HandoffClient;
  /** Trusts another person's device on this worker. */
  trust: RelayDevice['trust'];
  moves: SessionMovesApi;
  projects(): Promise<Project[]>;
  /** The folders linked to a named project. */
  folders(projectId: string): Promise<string[]>;
  adapters(): Promise<AdapterInfo[]>;
  close(): void;
}

const TIMEOUT_MS = 120_000;
/** 50 MB over a slow connection. */
const TRANSFER_MS = 20 * 60_000;
const PROBE_MS = 10_000;
const LEGACY =
  'This move was saved before Mainframe could tell which worker holds it. Mainframe can’t open it from this link.';

export function fetcher(label: string, timeout = TIMEOUT_MS, stop?: AbortSignal) {
  return async (...[url, init]: Parameters<ClientFetch>): Promise<Response> => {
    try {
      return await fetch(url, {
        ...(init as RequestInit),
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        signal: stop ? AbortSignal.any([stop, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
      });
    } catch {
      throw new Error(`${label} is offline or unreachable.`);
    }
  };
}

export const accessTo = ({ baseUrl, token }: DaemonTarget) => ({ getBaseUrl: () => baseUrl, getToken: () => token });

/** Streams a chat's files from the worker in use to `destination`, until `stop`. */
export function transferTo({ target, label }: DestinationClient, stop: AbortSignal): TransferPort {
  const source = getActiveDaemon();
  const files = (worker: DaemonTarget, name: string) =>
    createMoveTransferApi(createHttpClient(accessTo(worker), fetcher(name, TRANSFER_MS, stop)), 0);
  return {
    exportBundle: files(source, source.label).exportBundle,
    uploadBundle: files(target, label).uploadBundle,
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

/** The project worker already in use needs no second ticket. */
const isOpenWorkspace = (dest: MoveDestination) => !dest.grant && dest.id === getActiveDaemon().id;

async function personalTarget(dest: MoveDestination) {
  const target = await daemonTarget(dest.id);
  if (!target) throw new Error(dest.id === 'local' ? 'This Mac isn’t reachable from here.' : 'Pair this worker again.');
  if (target.kind === 'remote' && !target.token) throw new Error(`Pair ${dest.label} again to use it.`);
  return { target, close: () => undefined };
}

async function targetOf(dest: MoveDestination) {
  if (!isWorkspace(dest.id)) return personalTarget(dest);
  if (isOpenWorkspace(dest)) return { target: getActiveDaemon(), close: () => undefined };
  return workspaceTarget(dest);
}

export async function connectDestination(dest: MoveDestination): Promise<DestinationClient> {
  const { target, close } = await targetOf(dest);
  const access = accessTo(target);
  const send = fetcher(dest.label);
  const http = createHttpClient(access, send);
  const base = http.apiBase();
  const moves = createSessionMovesApi(http, 0);
  return {
    id: dest.id,
    linkId: isWorkspace(dest.id) ? dest.id : await workerLink(moves, dest.label),
    label: dest.label,
    target,
    handoffs: handoffClient(access, send),
    trust: createRelayDevice((path, body) => http.request(body ? 'POST' : 'GET', `${base}/api/relay/${path}`, body))
      .trust,
    moves,
    projects: () => http.request<Project[]>('GET', `${base}/api/projects`),
    folders: (id) => http.request<string[]>('GET', `${base}/api/projects/${encodeURIComponent(id)}/folders`),
    adapters: () => http.request<AdapterInfo[]>('GET', `${base}/api/adapters`),
    close,
  };
}

/** A project worker, with the grant Cloud gives this member for it now. */
export async function projectWorker(id: string, account: Account, projectId: string): Promise<MoveDestination> {
  const workers = await createCloudWorkersApi(account.transport, projectId).list();
  const worker = workers.find((w) => !w.retiredAt && 'workspace:' + w.workspaceId === id);
  if (!worker) throw new Error('You no longer have access to that project worker.');
  return { id, label: worker.name, grant: { worker, account } };
}

/** The destination a committed link names, with the grant a workspace needs. */
export async function linkDestination(workerId: string, localId: string): Promise<MoveDestination> {
  if (isWorkerLink(workerId)) return resolveWorker(workerId, (label) => fetcher(label, PROBE_MS));
  if (!isWorkspace(workerId)) throw new Error(LEGACY);
  const access = projectAccess(localId);
  if (!access) throw new Error('Sign in to this project to open its workspace.');
  return projectWorker(workerId, access.account, access.project.id);
}
