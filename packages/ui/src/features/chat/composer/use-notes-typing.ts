import { useEffect, type FocusEvent, type KeyboardEvent } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { useChatExtrasSelector } from '../runtime/chat-extras';
import { endWriting, noteText, noteTyping } from './writing';

const EDITS: readonly string[] = ['Backspace', 'Delete'];

/** For the message card: keys that change text count as writing, and an empty box, sent or cleared, as done. */
export function useNotesTyping() {
  const chatId = useChatExtrasSelector((extras) => extras?.state.chatId);
  const written = useAuiState((s) => (s.composer?.text ?? '') !== '');
  useEffect(() => {
    if (!chatId) return;
    noteText(chatId, written);
    return () => noteText(chatId, false);
  }, [chatId, written]);
  return {
    onKeyDownCapture: ({ key, metaKey, ctrlKey, nativeEvent }: KeyboardEvent) => {
      const types = nativeEvent.isComposing || EDITS.includes(key) || (key.length === 1 && !metaKey && !ctrlKey);
      if (chatId && types) noteTyping(chatId);
    },
    onBlur: ({ currentTarget, relatedTarget }: FocusEvent<HTMLElement>) => {
      if (!currentTarget.contains(relatedTarget)) endWriting();
    },
  };
}
