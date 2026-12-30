import { useCallback, useEffect } from 'react';
import { useAui } from '@assistant-ui/react';
import { useSideChatScope } from '@/features/side-chat/side-chat-scope';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { useChatExtras } from '../runtime/chat-extras';
import { rememberCopy } from '../copied-answer';
import { selectedMessageId } from './quote-source';

/** Keeps where a text was copied, for the session it may be pasted in. */
export function useRememberCopy(): (text: string, messageId: string | undefined, markdown?: boolean) => void {
  const aui = useAui();
  const side = useSideChatScope();
  const own = useChatExtras()?.state.chatId;
  const chatId = side?.parentChatId ?? own;
  return useCallback(
    (text, messageId, markdown) => {
      if (!chatId) return;
      const message = messageId && aui.thread.getState().messages.find(({ id }) => id === messageId);
      const at = message ? message.createdAt : undefined;
      const title = chatControllerRegistry.get(chatId)?.getState().chatConfig?.title;
      rememberCopy({ text, chatId, title, at, markdown, messageId: side ? undefined : messageId });
    },
    [aui, side, chatId],
  );
}

/** Copying with the keyboard or a menu, in this transcript. */
export function useRememberCopiedSelection(): void {
  const remember = useRememberCopy();
  const side = useSideChatScope()?.sideChatId;
  const own = useChatExtras()?.state.chatId;
  const shown = side ?? own;
  useEffect(() => {
    const onCopy = () => {
      const selection = window.getSelection();
      const messageId = selectedMessageId(selection);
      const node = selection?.anchorNode;
      const at = node instanceof Element ? node : node?.parentElement;
      const thread = at?.closest<HTMLElement>('[data-mf-chat-thread]')?.dataset.mfChatId;
      if (selection && messageId && thread === shown) remember(selection.toString(), messageId);
    };
    document.addEventListener('copy', onCopy);
    return () => document.removeEventListener('copy', onCopy);
  }, [remember, shown]);
}
