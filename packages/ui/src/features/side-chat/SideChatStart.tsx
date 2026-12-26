import { useSideChatScope } from './side-chat-scope';
import { useKnowsMainChat, useSentMainChat } from './use-main-chat-known';

/** The first line of a conversation; a side chat that was sent the main chat says how far it knows it. */
export function ConversationStart() {
  const known = useSentMainChat();
  if (!useSideChatScope() || !known) return <span>Beginning of conversation</span>;
  return <span data-testid="side-chat-knows">Knows the main chat{known.until && ` up to ${known.until}`}</span>;
}

/** What the side chat sees, on one line that stays. */
export function SideChatHeader({ chatId }: { chatId: string }) {
  const knows = useKnowsMainChat(chatId);
  return (
    <p
      data-testid={`side-chat-header-${chatId}`}
      className="shrink-0 border-b px-3 py-1.5 text-xs text-muted-foreground"
    >
      {knows ? 'Works in the same folder' : 'Doesn’t see the main chat, works in the same folder'}
    </p>
  );
}
