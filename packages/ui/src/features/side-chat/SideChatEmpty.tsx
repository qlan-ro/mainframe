import { useChatExtrasSelector } from '@/features/chat/runtime/chat-extras';

/** What a side chat is, until its first message. */
export function SideChatEmpty() {
  const ready = useChatExtrasSelector((extras) => extras?.state.loadState.type === 'ready');
  if (!ready) return null;
  return (
    <p data-testid="side-chat-empty" className="mx-auto max-w-80 py-8 text-center text-sm text-muted-foreground">
      Ask something on the side. Replies stay here until you quote them in the main chat.
    </p>
  );
}
