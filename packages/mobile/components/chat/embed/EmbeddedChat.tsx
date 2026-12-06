import { EmbeddedComposer } from './EmbeddedComposer';
import { useCallback, useRef } from 'react';
import { useFocusEffect, useNavigation } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Text } from '../../ui/text';
import { ChatHeader } from '../ChatHeader';
import { ReadOnlyFooter } from '../ReadOnlyFooter';
import { useChatsStore } from '../../../store/chats';
import { useTranscriptHost } from './TranscriptHost';

export function EmbeddedChat({ chatId, readOnly }: { chatId: string; readOnly: boolean }) {
  const chat = useChatsStore((s) => s.chats.find((c) => c.id === chatId));
  const placeholder = useRef<View>(null);
  const { activate, position, state, unavailable, retry } = useTranscriptHost();
  const navigation = useNavigation<{
    addListener(event: 'transitionEnd', callback: () => void): () => void;
  }>();
  useFocusEffect(
    useCallback(() => {
      const deactivate = activate(chatId, placeholder);
      const unsubscribe = navigation.addListener('transitionEnd', position);
      return () => {
        unsubscribe();
        deactivate();
      };
    }, [activate, chatId, navigation, position]),
  );

  return (
    <View className="flex-1 bg-mv-window-bg">
      <ChatHeader chat={chat} isWorking={state.chatId === chatId && state.running} />
      <View ref={placeholder} collapsable={false} onLayout={position} className="flex-1 bg-white dark:bg-[#171717]">
        {unavailable && (
          <Pressable onPress={retry} className="flex-1 items-center justify-center">
            <Text className="text-mv-text">Transcript unavailable. Tap to reload.</Text>
          </Pressable>
        )}
      </View>
      {readOnly ? <ReadOnlyFooter /> : <EmbeddedComposer chatId={chatId} chat={chat} />}
    </View>
  );
}
