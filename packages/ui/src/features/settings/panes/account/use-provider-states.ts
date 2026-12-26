import { useEffect, useMemo, useState } from 'react';
import { listNames } from '@qlan-ro/mainframe-client-core/api/shared-bot-audience';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import { isPersonalSsh } from '@/features/daemon/personal-worker';
import { workerProviders, PROVIDER_NAMES } from '@/features/daemon/worker-providers';
import { markAuthFailure } from '@/lib/daemon/auth-failure-store';
import { WorkerUnavailable, WorkerOffline, workerApi } from '@/features/projects/placement/worker-client';

const NONE = { names: '', problem: 'No AI provider', others: 'Sessions can’t run here yet' };

export type ProviderState = { names: string; problem?: string; others?: string; fix?: 'Sign in' | 'Install' };

/** Only a worker this Mac set up over SSH can say whether its providers are signed in. The others say what is installed. */
async function providersOn(d: DaemonMeta): Promise<ProviderState | undefined> {
  if (!isPersonalSsh(d.id)) {
    const adapters = await (await workerApi(d.id)).adapters();
    const names = adapters.filter((a) => a.installed).map((a) => a.name);
    return names.length ? { names: listNames(names) } : NONE;
  }
  const installed = (await workerProviders(d)).filter((p) => p.installed);
  if (!installed.length) return { ...NONE, fix: 'Install' };
  const missing = installed.filter((p) => p.account === 'signed-out').map((p) => PROVIDER_NAMES[p.provider]);
  const names = listNames(installed.map((p) => PROVIDER_NAMES[p.provider]));
  if (!missing.length) return { names };
  const others = installed
    .filter((p) => p.account !== 'signed-out')
    .map((p) => PROVIDER_NAMES[p.provider] + (p.account === 'signed-in' ? ' is ready' : ''))
    .join(', ');
  const problem = listNames(missing) + (missing.length === 1 ? ' needs sign-in' : ' need sign-in');
  return { names, problem, others, fix: 'Sign in' };
}

/** What is known about the providers of each worker that answers. Asked again once `paused` ends, as a dialog may have changed it. */
export function useProviderStates(answering: DaemonMeta[], paused: boolean) {
  const asked = JSON.stringify(answering.map(({ id, host, kind }) => ({ id, host, kind })));
  const request = useMemo(() => (paused ? null : (JSON.parse(asked) as DaemonMeta[])), [asked, paused]);
  type States = Record<string, ProviderState | undefined>;
  const [known, setKnown] = useState<{ request: typeof request; values: States }>();
  useEffect(() => {
    if (!request) return;
    let live = true;
    for (const d of request)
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
        .then(
          (state) =>
            live &&
            setKnown((all) => ({
              request,
              values: { ...(all?.request === request ? all.values : {}), [d.id]: state },
            })),
        );
    return () => {
      live = false;
    };
  }, [request]);
  return known?.request === request ? known.values : ({} as States);
}
