import { useMemo } from 'react';
import { useDraftItems } from '../chat/composer/draft-content/draft-content-store';
import { useThreadMessagesSelector } from '../chat/view-model/message-data';
import { findMainChat } from './main-chat-quote';

/** The main chat in the side chat's first message. */
export function useSentMainChat() {
  const text = useThreadMessagesSelector((messages) => {
    const first = messages.find((message) => message.role === 'user');
    return first?.content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n') ?? '';
  });
  return useMemo(() => findMainChat(text), [text]);
}

/** Whether the side chat has the main chat: sent, or attached to its first message. */
export function useKnowsMainChat(sideChatId: string): boolean {
  const attached = useDraftItems(sideChatId).some((item) => item.kind === 'quote' && findMainChat(item.quote));
  return !!useSentMainChat() || attached;
}
