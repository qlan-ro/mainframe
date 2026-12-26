import { useEffect, useState } from 'react';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import type { DaemonStatus } from '@/features/daemon/daemon-status';
import { daemonOrigin, verifyDaemon } from '@/features/daemon/pair-daemon';
import { workerProviders } from '@/features/daemon/worker-providers';
import { isPersonalSsh } from '@/features/daemon/personal-worker';
import { useDaemonStatus } from '@/features/daemon/use-daemon-status';

/** `unknown`: an SSH worker out of use. Asking whether it answers would open its connection. */
export type WorkerState = DaemonStatus | 'unknown';

/** Whether each paired address answers, asked once when the page opens and again for a new pairing. */
function useAnswers(workers: DaemonMeta[]): Record<string, boolean> {
  const [answers, setAnswers] = useState<Record<string, boolean>>({});
  const addresses = JSON.stringify(
    workers.filter((d) => d.kind === 'remote' && !isPersonalSsh(d.id)).map((d) => [d.id, daemonOrigin(d)]),
  );
  useEffect(() => {
    let live = true;
    for (const [id, origin] of JSON.parse(addresses) as [string, string][])
      void verifyDaemon(origin).then(({ ok }) => live && setAnswers((all) => ({ ...all, [id]: ok })));
    return () => {
      live = false;
    };
  }, [addresses]);
  return answers;
}

export function useWorkerStates(workers: DaemonMeta[], activeId: string) {
  const statusOf = useDaemonStatus();
  const answers = useAnswers(workers);
  const [checked, setChecked] = useState<Record<string, WorkerState>>({});
  const check = async (d: DaemonMeta) => {
    const key = JSON.stringify([d.id, d.host]);
    const update = (state: WorkerState) => setChecked((old) => ({ ...old, [key]: state }));
    update('connecting');
    try {
      const ok = isPersonalSsh(d.id)
        ? await workerProviders(d).then(() => true)
        : (await verifyDaemon(daemonOrigin(d))).ok;
      update(ok ? 'connected' : 'unreachable');
    } catch {
      update('unreachable');
    }
  };
  const stateOf = (d: DaemonMeta): WorkerState => {
    const status = statusOf(d.id);
    if (d.id === activeId || d.kind === 'local' || status === 'needs-repair') return status;
    const latest = checked[JSON.stringify([d.id, d.host])];
    if (latest) return latest;
    if (isPersonalSsh(d.id)) return 'unknown';
    const answered = answers[d.id];
    if (answered === undefined) return 'connecting';
    return answered ? 'connected' : 'unreachable';
  };
  return { stateOf, check };
}
