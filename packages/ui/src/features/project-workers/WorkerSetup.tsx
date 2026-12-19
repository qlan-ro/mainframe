import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { CloudWorker, CloudWorkersApi } from '@qlan-ro/mainframe-client-core/api/cloud-workers';
import { obtain, release, workspaceOrigin } from './workspace-access';
import { workerFailure } from './worker-state';

interface Props {
  worker: CloudWorker;
  api: CloudWorkersApi;
}
const unavailable = 'Couldn’t reach this worker. Check its setup and try again.';
const denied = 'Access changed. Refresh the worker list.';

function installedNames(body: unknown) {
  if (!body || typeof body !== 'object' || !('data' in body) || !Array.isArray(body.data)) throw new Error(unavailable);
  const names: string[] = [];
  for (const provider of body.data as unknown[]) {
    if (
      !provider ||
      typeof provider !== 'object' ||
      !('name' in provider) ||
      typeof provider.name !== 'string' ||
      !provider.name.trim() ||
      !('installed' in provider) ||
      typeof provider.installed !== 'boolean'
    )
      throw new Error(unavailable);
    if (provider.installed) names.push(provider.name);
  }
  return names.length
    ? 'Installed on your workspace · ' + names.join(', ')
    : 'Connected. No provider CLIs are installed on your workspace.';
}

async function setup({ worker, api }: Props, signal: AbortSignal) {
  if (!worker.workspaceId || worker.retiredAt) return denied;
  const origin = workspaceOrigin(worker.workspaceId);
  const ticket = await obtain(api, worker);
  try {
    signal.throwIfAborted();
    const response = await fetch(origin + '/api/adapters', {
      headers: { Authorization: 'Bearer ' + ticket.ticket },
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    });
    if (response.status === 401 || response.status === 403) return denied;
    if (!response.ok) return unavailable;
    return installedNames(await response.json());
  } finally {
    release(api, worker, ticket);
  }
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
      const failure = workerFailure(error);
      if (!controller.signal.aborted) setMessage(failure === 'denied' || failure === 'changed' ? denied : unavailable);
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
