import { useCallback, useEffect } from 'react';
import { BackHandler, Keyboard } from 'react-native';
import { useNavigation } from 'expo-router';
import type { useTranscriptHost } from './TranscriptHost';

/** The Workspace of one chat screen: while it is open, going back returns to the chat. */
export function useChatWorkspace(
  chatId: string,
  focused: boolean,
  { state, show }: ReturnType<typeof useTranscriptHost>['workspace'],
) {
  const navigation = useNavigation();
  const own = state?.chatId === chatId ? state : null;
  const open = own?.open ?? false;
  const setOpen = useCallback((next: boolean) => show(chatId, next), [chatId, show]);
  useEffect(() => {
    navigation.setOptions({ gestureEnabled: !open });
    if (open) Keyboard.dismiss();
  }, [navigation, open]);
  useEffect(() => {
    if (!open || !focused) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setOpen(false);
      return true;
    });
    return () => subscription.remove();
  }, [open, focused, setOpen]);
  return { open, tabs: own?.tabs ?? 0, setOpen };
}
