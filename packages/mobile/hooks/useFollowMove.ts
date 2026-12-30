import { useEffect, useEffectEvent, useRef } from 'react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { getChat } from '../lib/api';
import { followMove } from '../lib/open-push';
import { useChatsStore } from '../store/chats';

/**
 * An original that is gone from the lists, opened from an old notification, leads to the chat that stands for it.
 * A chat that moves while it is on screen stays there: the person is reading it.
 */
export function useFollowMove(chatId: string, chat: Chat | undefined, focused: boolean) {
  const missing = useChatsStore((s) => s.chatsLoaded && !s.chats.some(({ id }) => id === chatId));
  const seen = useRef(false);
  const onScreen = useRef(focused);
  useEffect(() => {
    onScreen.current = focused;
    return () => void (onScreen.current = false);
  }, [focused]);
  useEffect(() => {
    if (!missing) return;
    let current = true;
    getChat(chatId)
      .then((found) => current && useChatsStore.getState().addChat(found))
      .catch((error: unknown) => console.warn('[chat] could not read the opened chat', error));
    return () => void (current = false);
  }, [chatId, missing]);
  const follow = useEffectEvent(() => {
    if (chat?.moved) followMove(chat.moved, () => onScreen.current).catch(console.warn);
  });
  const known = chat !== undefined;
  useEffect(() => {
    if (!known || seen.current) return;
    seen.current = true;
    follow();
  }, [known]);
}
