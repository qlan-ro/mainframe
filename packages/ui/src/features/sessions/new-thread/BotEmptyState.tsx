import { useRecipient } from '@/features/chat/composer/use-recipient';
import { useChatExtrasSelector } from '@/features/chat/runtime/chat-extras';

/** Who answers here, above the message box of a bot's chat until its first message. */
export function BotEmptyState() {
  const recipient = useRecipient();
  const ready = useChatExtrasSelector((extras) => extras?.state.loadState.type === 'ready');
  if (!ready || !recipient) return null;
  return (
    <div data-testid="bot-chat-empty" className="flex min-h-full flex-col justify-end gap-1 px-3 pb-4">
      <p className="text-headline font-semibold text-foreground">{recipient.name}</p>
      <p className="text-body text-muted-foreground">{recipient.about ?? 'This conversation is private to you.'}</p>
    </div>
  );
}
