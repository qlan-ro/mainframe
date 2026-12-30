import { useAuiState } from '@assistant-ui/react';
import { activeSessionCustom } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import { endOfTerminal } from '@qlan-ro/mainframe-client-core/transcript/view-model/time-markers';
import { formatCompactTime } from '@/features/sessions/compact-time';
import { Checkpoint } from '../messages/Checkpoint';
import { useThreadMessagesSelector } from '../view-model/message-data';

/** The line under a message where a session brought in from the terminal goes on in Mainframe. */
export function TerminalDivider({ index }: { index: number }) {
  const importedAt = useAuiState((s) => activeSessionCustom(s.threadListItem, s.threads.threadItems)?.importedAt);
  const age = useThreadMessagesSelector((messages) => {
    const sent = importedAt ? endOfTerminal(messages, index, Date.parse(importedAt)) : null;
    return sent === null ? null : formatCompactTime(sent, Date.now());
  });
  if (age === null) return null;
  return (
    <Checkpoint data-testid="chat-terminal-divider" className="my-1 mf-tr-clock text-(--mf-tr-muted) tabular-nums">
      From your terminal, {age === 'now' ? 'just now' : `${age} ago`}
    </Checkpoint>
  );
}
