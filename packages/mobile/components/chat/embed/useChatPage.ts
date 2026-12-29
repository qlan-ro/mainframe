import { useCallback, useEffect } from 'react';
import { Keyboard } from 'react-native';
import { usePreventRemove } from 'expo-router';
import type { useTranscriptHost } from './TranscriptHost';

const LEAVES_ONE_SCREEN = ['GO_BACK', 'POP'];

/** The page open over this chat's transcript. Back, by its button, a swipe or the system, leaves the page first. */
export function useChatPage(chatId: string, { state, command }: ReturnType<typeof useTranscriptHost>['pages']) {
  const page = state?.chatId === chatId ? state.page : null;
  const open = page !== null;
  const back = useCallback(() => command(chatId, 'back'), [chatId, command]);
  const close = useCallback(() => command(chatId, 'close'), [chatId, command]);
  const stop = useCallback(() => command(chatId, 'stop'), [chatId, command]);
  useEffect(() => {
    if (open) Keyboard.dismiss();
  }, [open]);
  usePreventRemove(open, ({ data, repeat }) => {
    if (LEAVES_ONE_SCREEN.includes(data.action.type)) back();
    else repeat();
  });
  return { page, back, close, stop };
}
