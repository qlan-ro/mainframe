import { useAuiState } from '@assistant-ui/react';
import { backgroundAgentsWork } from '@qlan-ro/mainframe-client-core/controller/background-agents';
import { isTurnOpen, useChatExtrasSelector } from '../../runtime/chat-extras';
import type { BusyWith } from './delivery-hint';

/** What a message sent now meets: the running turn, background agents alone, or nothing. */
export function useBusyWith(): BusyWith | null {
  const isRunning = useAuiState((s) => s.thread.isRunning);
  const agents = useChatExtrasSelector(
    (extras) => extras != null && !isTurnOpen(extras.state) && backgroundAgentsWork(extras.state),
  );
  if (isRunning) return 'turn';
  return agents ? 'agents' : null;
}
