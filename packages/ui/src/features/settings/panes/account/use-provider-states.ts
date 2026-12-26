import { useEffect, useState } from 'react';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import { isPersonalSsh } from '@/features/daemon/personal-worker';
import { workerProviders, PROVIDER_NAMES } from '@/features/daemon/worker-providers';
import { markAuthFailure } from '@/lib/daemon/auth-failure-store';
import { WorkerUnavailable, WorkerOffline, workerApi } from '@/features/projects/placement/worker-client';

export type ProviderState = { names: string; fix?: 'Sign in' | 'Install' };

/** Only a worker this Mac set up over SSH can say whether its providers are signed in. The others say what is installed. */
async function providersOn(d: DaemonMeta): Promise<ProviderState | undefined> {
  if (!isPersonalSsh(d.id)) {
    const adapters = await (await workerApi(d.id)).adapters();
    const names = adapters
      .filter((a) => a.installed)
      .map((a) => a.name)
      .join(', ');
    return { names: names || 'No AI provider' };
  }
  const installed = (await workerProviders(d)).filter((p) => p.installed);
  if (!installed.length) return { names: 'No AI provider', fix: 'Install' };
  const missing = installed.filter((p) => p.account === 'signed-out');
  const names = installed.map((p) => PROVIDER_NAMES[p.provider]).join(', ');
  return missing.length
    ? { names: 'Needs sign-in · ' + missing.map((p) => PROVIDER_NAMES[p.provider]).join(', '), fix: 'Sign in' }
    : { names };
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
