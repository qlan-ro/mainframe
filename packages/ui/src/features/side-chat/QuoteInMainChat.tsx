import { Quote } from 'lucide-react';
import { useAuiState } from '@assistant-ui/react';
import { ActionIconButton } from '../chat/messages/action-icon-button';
import { sourceAt } from '../chat/thread/quote-source';
import { useMessageSelector } from '../chat/view-model/message-data';
import { useReplyText } from '../chat/messages/use-reply-text';
import { takeText } from '../chat/outbox/open-composers';
import { useComposerSegments } from '../chat/composer/segments/segment-store';
import { findByChatId } from '../chat/orchestration/use-session-items';

export function QuoteInMainChat({ parentChatId }: { parentChatId: string }) {
  const reply = useReplyText();
  const at = useMessageSelector((message) => message.createdAt as Date | undefined);
  const id = useAuiState((s) => findByChatId(s.threads.threadItems, parentChatId)?.id);
  if (!id) return null;
  function quote() {
    const text = reply().trim();
    if (!id || !text) return;
    const { append } = useComposerSegments.getState();
    append(id, {
      quote: text,
      liveText: takeText(id),
      source: sourceAt('From the side chat', at),
      markdown: true,
    });
  }
  return (
    <ActionIconButton
      tooltip="Quote in the main chat"
      aria-label="Quote in the main chat"
      data-testid="chat-quote-in-main"
      onClick={quote}
    >
      <Quote />
    </ActionIconButton>
  );
}
