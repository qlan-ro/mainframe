import { useIsConnected } from '@/app/ConnectionStatusContext';
import { useNeedsYou } from '../../needs-you/use-needs-you';

/** How many things wait for the person. Nothing on a worker that can't be reached can be answered, so it doesn't count. */
export function useWaitingCount(): number {
  const waiting = useNeedsYou().length;
  return useIsConnected() ? waiting : 0;
}
