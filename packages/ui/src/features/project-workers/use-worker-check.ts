import { useCallback, useEffect, useRef, useState } from 'react';
import type { CloudWorker, CloudWorkersApi } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { getHost } from '@/lib/host';
import { installedHere, nativeMessage } from '../daemon/personal-worker';
import { AccessRefused, installedAdapters } from './installed-adapters';
import { obtain, release, workspaceOrigin } from './workspace-access';
import { workerFailure } from './worker-state';

/** What this person's own workspace on the worker answered. */
export interface WorkerCheck {
  state: 'none' | 'checking' | 'connected' | 'failed';
  detail?: string;
  /** Why sessions can't run there. */
  problem?: string;
}

const DENIED = 'Your access changed. Open the Workers tab again to see the current list.';
const NO_PROVIDER = 'No AI provider is installed there yet, so sessions can’t run.';

/** After the server restarts nothing runs there, so a worker this Mac installed is started again first. */
async function wake(worker: CloudWorker) {
  const installed = (await installedHere()).find((w) => w.cloudWorkerId === worker.id);
  if (installed) await getHost().personalWorkers?.startWorkspace(installed.workerId);
}

async function installedNames(api: CloudWorkersApi, worker: CloudWorker, signal: AbortSignal) {
  const origin = workspaceOrigin(worker.workspaceId ?? '');
  const ticket = await obtain(api, worker);
  try {
    signal.throwIfAborted();
    return (await installedAdapters(origin, ticket.ticket, signal)).map((a) => a.name);
  } finally {
    release(api, worker, ticket);
  }
}

function describe(error: unknown, unreachable: string) {
  if (error instanceof AccessRefused) return DENIED;
  const failure = workerFailure(error);
  return failure === 'denied' || failure === 'changed' ? DENIED : nativeMessage(error, unreachable);
}

/** Asks once when the row appears, and again when the person checks. Only the latter starts a stopped worker. */
export function useWorkerCheck(api: CloudWorkersApi, worker: CloudWorker, unreachable: string) {
  const usable = !!worker.workspaceId;
  const [result, setResult] = useState<WorkerCheck>({ state: usable ? 'checking' : 'none' });
  const active = useRef<AbortController | null>(null);
  const latest = useRef(worker);
  useEffect(() => {
    latest.current = worker;
  });
  const ask = useCallback(
    async (byPerson: boolean) => {
      active.current?.abort();
      const { signal } = (active.current = new AbortController());
      const show = (next: WorkerCheck) => !signal.aborted && setResult(next);
      try {
        if (byPerson) await wake(latest.current);
        signal.throwIfAborted();
        const names = await installedNames(api, latest.current, signal);
        if (!names.length) return show({ state: 'connected', problem: NO_PROVIDER });
        show({ state: 'connected', detail: byPerson ? `Installed there: ${names.join(', ')}.` : undefined });
      } catch (error) {
        show({ state: 'failed', problem: describe(error, unreachable) });
      }
    },
    [api, unreachable],
  );
  useEffect(() => {
    if (usable) void ask(false);
    return () => active.current?.abort();
  }, [ask, usable, worker.workspaceId]);
  function check() {
    setResult({ state: 'checking' });
    void ask(true);
  }
  return { result, check };
}
