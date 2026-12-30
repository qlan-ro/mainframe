/** One banner for a worker that went away while agents worked there and did not come back. */
import { formatClock } from '@/lib/format-clock';
import { checkInternet } from '@/lib/internet';
import { agents } from '../daemon/offline-text';
import { workerLabel } from '../projects/placement/worker-client';
import { LOCAL_WORKER } from '../projects/placement/placement-store';
import { useWorkerSessions, workingOn } from '../sessions/runtime/worker-sessions';
import { raiseBanner } from './raise-banner';

export const AWAY_MS = 5 * 60_000;
/** A timer later than this slept with the computer: the worker may be there again. */
const LATE_MS = 60_000;

export function watchOffline(): () => void {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const entryOf = (id: string) => useWorkerSessions.getState().workers[id];

  const wait = (id: string) => {
    const due = Date.now() + AWAY_MS;
    timers.set(
      id,
      setTimeout(() => (Date.now() - due > LATE_MS ? wait(id) : void tell(id)), AWAY_MS),
    );
  };
  const tell = async (id: string) => {
    if (!(await checkInternet())) return timers.has(id) ? wait(id) : undefined;
    const entry = entryOf(id);
    if (!timers.delete(id) || !entry || entry.online) return;
    const at = entry.answeredAt === undefined ? '' : ` at ${formatClock(entry.answeredAt)}`;
    raiseBanner(`${workerLabel(id)} is offline`, `${agents(workingOn(entry))} working there${at}`);
  };

  const stop = useWorkerSessions.subscribe(({ workers }, { workers: before }) => {
    for (const id of new Set([...Object.keys(before), ...timers.keys()])) {
      if (workers[id] === before[id] || id === LOCAL_WORKER) continue;
      if (!workers[id] || workers[id].online) {
        clearTimeout(timers.get(id));
        timers.delete(id);
      } else if (before[id]?.online && workingOn(workers[id]) > 0) wait(id);
    }
  });
  return () => {
    stop();
    timers.forEach(clearTimeout);
    timers.clear();
  };
}
