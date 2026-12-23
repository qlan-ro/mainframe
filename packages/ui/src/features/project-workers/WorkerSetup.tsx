import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { CloudWorker, CloudWorkersApi } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { getHost } from '@/lib/host';
import { nativeMessage } from '../daemon/personal-worker';
import { AccessRefused, installedAdapters } from './installed-adapters';
import { obtain, release, workspaceOrigin } from './workspace-access';
import { workerFailure } from './worker-state';

interface Props {
  worker: CloudWorker;
  api: CloudWorkersApi;
}
const unavailable = 'Couldn’t reach this worker. Check its setup and try again.';
const denied = 'Access changed. Refresh the worker list.';

/** After the server restarts nothing runs there, so a worker this Mac installed is started again first. */
async function wake({ worker }: Props) {
  const api = getHost().personalWorkers;
  const installed = (await api?.list().catch(() => []))?.find((w) => w.cloudWorkerId === worker.id);
  if (api && installed) await api.startWorkspace(installed.workerId);
}

async function setup(props: Props, signal: AbortSignal) {
  const { worker, api } = props;
  if (!worker.workspaceId || worker.retiredAt) return denied;
  const origin = workspaceOrigin(worker.workspaceId);
  await wake(props);
  signal.throwIfAborted();
  const ticket = await obtain(api, worker);
  try {
    signal.throwIfAborted();
    const names = (await installedAdapters(origin, ticket.ticket, signal)).map((a) => a.name);
    return names.length
      ? 'Installed on your workspace · ' + names.join(', ')
      : 'Connected. No provider CLIs are installed on your workspace.';
  } finally {
    release(api, worker, ticket);
  }
}

function describe(error: unknown) {
  if (error instanceof AccessRefused) return denied;
  const failure = workerFailure(error);
  return failure === 'denied' || failure === 'changed' ? denied : nativeMessage(error, unavailable);
}

export function WorkerSetup(props: Props) {
  const active = useRef<AbortController | null>(null);
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);
  useEffect(() => () => active.current?.abort(), []);
  async function check() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setMessage(undefined);
    try {
      const result = await setup(props, controller.signal);
      if (!controller.signal.aborted) setMessage(result);
    } catch (error) {
      if (!controller.signal.aborted) setMessage(describe(error));
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => void check()}
        disabled={busy}
        aria-label={`Check setup on ${props.worker.name}`}
      >
        {busy ? 'Checking…' : 'Check setup'}
      </Button>
      {message && (
        <p className="w-full wrap-anywhere px-1 text-meta text-muted-foreground" role="status">
          {message}
        </p>
      )}
    </>
  );
}
