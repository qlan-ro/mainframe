import { useIsConnected } from '@/app/ConnectionStatusContext';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useNeedsYou } from '../../needs-you/use-needs-you';
import { waitingSessions } from '../../needs-you/needs-you';
import { useWorkerSessions } from '../runtime/worker-sessions';

/** How many things wait for the person on every worker. Nothing on one that can't be reached can be answered, so it doesn't count. */
export function useWaitingCount(): number {
  const here = useNeedsYou().length;
  const connected = useIsConnected();
  const active = getActiveDaemon().id;
  const elsewhere = useWorkerSessions((s) =>
    Object.entries(s.workers).reduce(
      (count, [id, entry]) => (id === active || !entry.online ? count : count + waitingSessions(entry.items).length),
      0,
    ),
  );
  return (connected ? here : 0) + elsewhere;
}
