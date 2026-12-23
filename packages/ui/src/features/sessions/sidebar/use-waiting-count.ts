import { useIsConnected } from '@/app/ConnectionStatusContext';
import { isWaiting } from '../../needs-you/notices';
import { useNeedsYou } from '../../needs-you/use-needs-you';

/** How many things Home lists as waiting. Without the active worker, only what waits on the others and in shared bots can be answered. */
export function useWaitingCount(): number {
  const needs = useNeedsYou().filter(isWaiting);
  const connected = useIsConnected();
  return needs.filter((item) => connected || item.kind === 'bot' || ('elsewhere' in item && item.elsewhere)).length;
}
