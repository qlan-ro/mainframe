import { useMemo } from 'react';
import { useComposerSegments } from '../chat/composer/segments/segment-store';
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
  const attached = useComposerSegments(({ byThread }) => {
    const composition = byThread[sideChatId];
    const quotes = [...(composition?.committed ?? []).map(({ quote }) => quote), composition?.liveQuote?.text];
    return quotes.some((quote) => quote && findMainChat(quote));
  });
  return !!useSentMainChat() || attached;
}
