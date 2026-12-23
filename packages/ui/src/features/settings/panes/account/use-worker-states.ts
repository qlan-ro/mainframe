import { useEffect, useState } from 'react';
import type { DaemonMeta } from '@qlan-ro/mainframe-types';
import type { DaemonStatus } from '@/features/daemon/daemon-status';
import { daemonOrigin, verifyDaemon } from '@/features/daemon/pair-daemon';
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

export function useWorkerStates(workers: DaemonMeta[], activeId: string): (d: DaemonMeta) => WorkerState {
  const statusOf = useDaemonStatus();
  const answers = useAnswers(workers);
  return (d) => {
    const status = statusOf(d.id);
    if (d.id === activeId || d.kind === 'local' || status === 'needs-repair') return status;
    if (isPersonalSsh(d.id)) return 'unknown';
    const answered = answers[d.id];
    if (answered === undefined) return 'connecting';
    return answered ? 'connected' : 'unreachable';
  };
}
