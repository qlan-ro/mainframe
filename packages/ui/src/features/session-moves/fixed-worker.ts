/**
 * A connection that stays with its worker whichever one is active, for a move that goes on after the
 * person left the chat. Every request asks for access again, so a renewed token or ticket is used.
 */
import { createCloudWorkersApi, type CloudWorkerAccess } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { createAttachmentsApi, type LoadedAttachment } from '@qlan-ro/mainframe-client-core/api/attachments';
import { createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import type { ClientFetch } from '@qlan-ro/mainframe-client-core/api/http-port';
import {
  createMoveTransferApi,
  createSessionMovesApi,
  type MoveTransferApi,
  type SessionMovesApi,
} from '@qlan-ro/mainframe-client-core/api/session-moves';
import type { DaemonTarget } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { daemonTarget } from '../daemon/use-daemon-registry';
import { isWorkspace, obtain, release, workspaceOrigin } from '../project-workers/workspace-access';
import { dropTicket, workspaceTarget } from '../project-workers/workspace-target';
import { fetcher, TIMEOUT_MS, TRANSFER_MS, type MoveDestination } from './destinations';
import { handoffClient, type HandoffClient } from './person-transfer';

const RENEW_BEFORE = 60_000;

export interface FixedWorker {
  id: string;
  label: string;
  moves: SessionMovesApi;
  handoffs: HandoffClient;
  /** Reads or stores a chat's files until `stop`. */
  files: (stop: AbortSignal) => MoveTransferApi;
  /** A file of a message that was uploaded for a chat there. */
  attachment: (chatId: string, id: string) => Promise<LoadedAttachment>;
  target: () => Promise<DaemonTarget>;
  close: () => void;
}

interface Access {
  target: () => Promise<DaemonTarget>;
  close: () => void;
}

const nothing = () => undefined;

/** The active worker's own ticket ends when the person leaves it, so a project worker always gets another. */
function pairedAccess(id: string, label: string): Access {
  async function target() {
    const active = getActiveDaemon();
    const found = isWorkspace(id) ? await workspaceTarget(id) : active.id === id ? active : await daemonTarget(id);
    if (!found) throw new Error(`${label} is offline or unreachable.`);
    if (found.kind === 'remote' && !found.token) throw new Error(`Pair ${label} again to use it.`);
    return found;
  }
  return { target, close: nothing };
}

function grantedAccess({ id, label }: MoveDestination, { worker, account }: NonNullable<MoveDestination['grant']>) {
  const api = createCloudWorkersApi(account.transport, worker.projectId);
  let held: CloudWorkerAccess | undefined;
  async function target(): Promise<DaemonTarget> {
    if (!held || Date.parse(held.expiresAt) - Date.now() < RENEW_BEFORE) held = await obtain(api, worker);
    return { id, kind: 'remote', label, baseUrl: workspaceOrigin(held.workspaceId), token: held.ticket };
  }
  return { target, close: () => held && release(api, worker, held) };
}

export function fixedWorker(worker: MoveDestination): FixedWorker {
  const { id, label, grant } = worker;
  const { target, close } = grant ? grantedAccess(worker, grant) : pairedAccess(id, label);
  const sender = (timeout: number, stop?: AbortSignal) => {
    const send = fetcher(label, timeout, stop);
    return async (...[path, init]: Parameters<ClientFetch>): Promise<Response> => {
      const { baseUrl, token } = await target();
      const headers = { ...init?.headers, ...(token !== null && { Authorization: `Bearer ${token}` }) };
      const response = await send(baseUrl + path, { ...init, headers });
      if (response.status === 401 && isWorkspace(id)) dropTicket(id);
      return response;
    };
  };
  // Its address and token are only known per request, in `sender`.
  const late = { getBaseUrl: () => '', getToken: () => null };
  const send = sender(TIMEOUT_MS);
  const attachments = createAttachmentsApi(createHttpClient(late, send));
  return {
    id,
    label,
    target,
    close,
    moves: createSessionMovesApi(createHttpClient(late, send), 0),
    handoffs: handoffClient(late, send),
    attachment: (chatId, id) => attachments.getAttachment(0, chatId, id),
    files: (stop) => createMoveTransferApi(createHttpClient(late, sender(TRANSFER_MS, stop)), 0),
  };
}
