/**
 * This person's workers that can be asked without opening them: the one in use, This Mac, the paired ones and
 * the project workers they opened before.
 */
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import type { WorkerHandoffs } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';
import { daemonTarget, peekRemoteDaemons } from '../daemon/use-daemon-registry';
import { knownWorkspaces, workspaceKey } from '../project-workers/known-workspaces';
import { dropTicket, workspaceTarget } from '../project-workers/workspace-target';
import { accessTo, fetcher } from './destinations';
import { handoffClient, type HandoffClient } from './person-transfer';

export interface KnownWorker {
  id: string;
  label: string;
}

/** A worker that answered, and what it holds for hand-offs between people. */
export interface Asked {
  worker: KnownWorker;
  client: HandoffClient;
  held: WorkerHandoffs;
}

const ASK_MS = 8000;
const STREAM_MS = 30_000;
/** It reads the whole checkout and asks the Git remote. */
const PREPARE_MS = 5 * 60_000;

export function knownWorkers(): KnownWorker[] {
  const { id, label } = getActiveDaemon();
  const projectWorkers = knownWorkspaces().map((worker) => ({ id: workspaceKey(worker), label: worker.name }));
  const others = [{ id: 'local', label: 'This Mac' }, ...peekRemoteDaemons(), ...projectWorkers].filter(
    (worker) => worker.id !== id,
  );
  return [{ id, label }, ...others.map((worker) => ({ id: worker.id, label: worker.label }))];
}

const targetOf = (id: string) => (isWorkspace(id) ? workspaceTarget(id) : daemonTarget(id));

/** Undefined while the worker can't be reached, which says nothing about what it holds. */
export async function askWorker(worker: KnownWorker): Promise<Asked | undefined> {
  const active = getActiveDaemon();
  try {
    const target = active.id === worker.id ? active : await targetOf(worker.id);
    if (!target || (target.kind === 'remote' && !target.token)) return undefined;
    const access = accessTo(target);
    const held = await handoffClient(access, fetcher(worker.label, ASK_MS)).arrivals.list();
    const client = handoffClient(access, fetcher(worker.label, STREAM_MS));
    const { prepare } = handoffClient(access, fetcher(worker.label, PREPARE_MS)).source;
    return { worker, client: { ...client, source: { ...client.source, prepare } }, held };
  } catch (error) {
    if (isWorkspace(worker.id) && error instanceof ApiRequestError && error.status === 401) dropTicket(worker.id);
    return undefined;
  }
}
