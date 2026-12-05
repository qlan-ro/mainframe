import type { QueuedDraft } from './composer/queued-draft';
import type { DisplayContent } from '@qlan-ro/mainframe-types';
import { parseAgentText } from '../../lib/agent-message';
import { displayUserText } from '../../lib/session-reference';
import { AgentMessageCard } from './AgentMessageCard';
import { UserMessage } from './UserMessage';

interface UserTurnProps {
  messageId: string;
  content: DisplayContent[];
  isQueued?: boolean;
  pauseReason?: string;
  delivery?: string;
  blocked?: boolean;
  chatId?: string;
  attachmentIds?: string[];
  onCopyQueued?: (draft: QueuedDraft) => void;
  onEditQueued?: (text: string) => void;
  onCancelQueued?: () => void;
  onOpenChat?: (chatId: string) => void;
}

function textOf(content: DisplayContent[]): string {
  return content
    .filter((c): c is Extract<DisplayContent, { type: 'text' }> => c.type === 'text')
    .map((c) => c.text)
    .join('\n');
}

/**
 * One user turn. A turn another agent wrote (`chat_send` / `chat_launch` /
 * delegated task prompt or result) renders as a titled card; everything else is
 * the user's own bubble, with the agent-facing session-reference preamble hidden.
 * Queued turns keep their raw text so editing one re-sends exactly what was typed.
 */
export function UserTurn({
  messageId,
  content,
  isQueued,
  pauseReason,
  delivery,
  blocked,
  chatId,
  attachmentIds,
  onCopyQueued,
  onEditQueued,
  onCancelQueued,
  onOpenChat,
}: UserTurnProps) {
  const agentText = parseAgentText(textOf(content));
  if (agentText) return <AgentMessageCard parsed={agentText} messageId={messageId} onOpenChat={onOpenChat} />;

  const shown = isQueued
    ? content
    : content.map((c) => (c.type === 'text' ? { ...c, text: displayUserText(c.text) } : c));
  return (
    <UserMessage
      content={shown}
      isQueued={isQueued}
      pauseReason={pauseReason}
      delivery={delivery}
      blocked={blocked}
      chatId={chatId}
      messageId={messageId}
      attachmentIds={attachmentIds}
      onCopyQueued={onCopyQueued}
      onEditQueued={onEditQueued}
      onCancelQueued={onCancelQueued}
    />
  );
}
