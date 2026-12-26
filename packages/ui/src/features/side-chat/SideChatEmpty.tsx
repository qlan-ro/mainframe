import { useChatExtrasSelector } from '@/features/chat/runtime/chat-extras';
import { useKnowsMainChat } from './use-main-chat-known';

/** What a side chat is, until its first message. */
export function SideChatEmpty({ chatId }: { chatId: string }) {
  const knows = useKnowsMainChat(chatId);
  const ready = useChatExtrasSelector((extras) => extras?.state.loadState.type === 'ready');
  if (!ready) return null;
  return (
    <p data-testid="side-chat-empty" className="mx-auto max-w-80 py-8 text-center text-sm text-muted-foreground">
      {knows
        ? 'Ask something on the side. It knows the main chat so far, and replies stay here until you quote them there.'
        : 'Ask something on the side. It works in the same folder but does not see the main chat.'}
    </p>
  );
}
