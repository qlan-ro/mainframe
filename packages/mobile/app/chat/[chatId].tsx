import { useCallback } from 'react';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { DraftChat } from '../../components/chat/DraftChat';
import { EmbeddedChat } from '../../components/chat/embed/EmbeddedChat';
import { isTaskChat } from '../../lib/delegation';
import { useChatsStore } from '../../store/chats';
import { DRAFT_CHAT_ID } from '../../store/draft-session';

export default function ChatDetailScreen() {
  const { chatId, kind } = useLocalSearchParams<{ chatId: string; kind?: string }>();
  const chat = useChatsStore((s) => s.chats.find((c) => c.id === chatId));
  useFocusEffect(
    useCallback(() => {
      const { focusChat } = useChatsStore.getState();
      focusChat(chatId);
      return () => focusChat(null);
    }, [chatId]),
  );

  if (chatId === DRAFT_CHAT_ID) return <DraftChat />;
  const openedTask = kind === 'task';
  return (
    <EmbeddedChat
      key={chatId}
      chatId={chatId}
      openedTask={openedTask}
      readOnly={openedTask || !!(chat && isTaskChat(chat))}
    />
  );
}
