import { useIsConnected } from '@/app/ConnectionStatusContext';
import { useNeedsYou } from '../../needs-you/use-needs-you';

/** How many things Home lists as waiting. Without the active worker, only what waits somewhere else can be answered. */
export function useWaitingCount(): number {
  const needs = useNeedsYou();
  const connected = useIsConnected();
  return needs.filter((item) => {
    if (item.kind === 'session' && item.elsewhere?.offline) return false;
    return connected || item.kind === 'bot' || ('elsewhere' in item && item.elsewhere);
  }).length;
}
