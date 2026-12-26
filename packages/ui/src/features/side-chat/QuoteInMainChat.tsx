import { Quote } from 'lucide-react';
import { useAuiState } from '@assistant-ui/react';
import { Button } from '@/components/ui/button';
import { useReplyText } from '../chat/messages/use-reply-text';
import { useComposerSegments } from '../chat/composer/segments/segment-store';
import { findByChatId } from '../chat/orchestration/use-session-items';

export function QuoteInMainChat({ parentChatId }: { parentChatId: string }) {
  const reply = useReplyText();
  const id = useAuiState((s) => findByChatId(s.threads.threadItems, parentChatId)?.id);
  if (!id) return null;
  function quote() {
    const text = reply().trim();
    if (id && text)
      useComposerSegments.getState().append(id, { quote: text, liveText: '', source: 'From the side chat' });
  }
  return (
    <Button size="sm" variant="ghost" className="text-xs" onClick={quote}>
      <Quote />
      Quote in the main chat
    </Button>
  );
}
