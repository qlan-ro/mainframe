import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { SquareIcon, Volume2Icon } from 'lucide-react';
import { ActionIconButton } from '@/features/chat/messages/action-icon-button';
import { useReplyText } from '@/features/chat/messages/use-reply-text';
import { useActiveThreadId } from '@/features/chat/runtime/use-active-thread-id';
import { useMessageId, useMessageSelector } from '@/features/chat/view-model/message-data';
import { readAloud, stopReading, useReadAloud } from './read-aloud';

/** Under an agent's reply: reads its own words with the computer's voice, and stops. */
export function ReadAloudAction({ menu = false }: { menu?: boolean }) {
  const reply = useMessageId();
  const place = useActiveThreadId();
  const replyText = useReplyText();
  const reading = useReadAloud((s) => s.reading?.reply === reply && s.reading.place === place);
  const hasText = useMessageSelector(({ content }) =>
    content.some((part) => part.type === 'text' && part.text.trim().length > 0),
  );
  if (!place || !hasText || typeof speechSynthesis === 'undefined') return null;
  if (menu === reading) return null;
  if (reading) {
    return (
      <ActionIconButton
        tooltip="Stop reading"
        aria-label="Stop reading"
        data-testid="chat-message-read-stop"
        data-reading
        className="text-live"
        onClick={stopReading}
      >
        <SquareIcon className="fill-current" />
      </ActionIconButton>
    );
  }
  return (
    <DropdownMenuItem data-testid="chat-message-read" onSelect={() => void readAloud({ place, reply }, replyText())}>
      <Volume2Icon /> Read aloud
    </DropdownMenuItem>
  );
}
