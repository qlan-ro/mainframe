import { useEffect, useState } from 'react';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import { isPersonalSsh } from '@/features/daemon/personal-worker';
import { workerProviders } from '@/features/daemon/worker-providers';
import { markAuthFailure } from '@/lib/daemon/auth-failure-store';
import { WorkerUnavailable, WorkerOffline, workerApi } from '@/features/projects/placement/worker-client';

export type ProviderState = 'ready' | 'signed-out' | 'none';

/** Only a worker this Mac set up over SSH can say whether its providers are signed in. The others say what is installed. */
async function providersOn(d: DaemonMeta): Promise<ProviderState | undefined> {
  if (!isPersonalSsh(d.id)) {
    const adapters = await (await workerApi(d.id)).adapters();
    return adapters.some(({ installed }) => installed) ? undefined : 'none';
  }
  const installed = (await workerProviders(d)).filter((p) => p.installed);
  if (!installed.length) return 'none';
  if (installed.some(({ account }) => account === 'signed-in')) return 'ready';
  return installed.every(({ account }) => account === 'signed-out') ? 'signed-out' : undefined;
}

/** What is known about the providers of each worker that answers. Asked again once `paused` ends, as a dialog may have changed it. */
export function useProviderStates(answering: DaemonMeta[], paused: boolean) {
  const [known, setKnown] = useState<Record<string, ProviderState | undefined>>({});
  const asked = JSON.stringify(answering.map(({ id, host, kind }) => ({ id, host, kind })));
  useEffect(() => {
    if (paused) return;
    let live = true;
    for (const d of JSON.parse(asked) as DaemonMeta[])
      void providersOn(d)
        .catch((error: unknown) => {
          if (
            live &&
            d.kind === 'remote' &&
            !isPersonalSsh(d.id) &&
            error instanceof WorkerUnavailable &&
            !(error instanceof WorkerOffline)
          )
            markAuthFailure(d.id);
          return undefined;
        })
        .then((state) => live && setKnown((all) => ({ ...all, [d.id]: state })));
    return () => {
      live = false;
    };
  }, [asked, paused]);
  return known;
}
