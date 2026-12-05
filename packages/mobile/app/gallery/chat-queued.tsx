import { useEffect } from 'react';
import { View } from 'react-native';
import { ChatHeader } from '../../components/chat/ChatHeader';
import { MessageList } from '../../components/chat/MessageList';
import { Composer } from '../../components/chat/Composer';
import { useChatsStore } from '../../store/chats';
import { MV_CHAT, MV_CHAT_QUEUED_MESSAGES } from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

const QUEUED_TEXT = 'After that, also bump the reconnect jitter to 250ms';

export default function GalleryChatQueued() {
  useForceColorScheme('light');

  useEffect(() => {
    useChatsStore.getState().addChat(MV_CHAT);
    return () => useChatsStore.getState().removeChat(MV_CHAT.id);
  }, []);

  if (!__DEV__) return null;

  return (
    <View testID="gallery-chat-queued" className="flex-1 bg-mv-window-bg">
      <ChatHeader chat={MV_CHAT} isWorking />
      <MessageList
        messages={MV_CHAT_QUEUED_MESSAGES}
        chatAdapterId={MV_CHAT.adapterId}
        isWorking
        onEditQueued={() => {}}
        onCancelQueued={() => {}}
      />
      <Composer
        onSend={() => {}}
        chatId={MV_CHAT.id}
        projectId={MV_CHAT.projectId}
        adapterId={MV_CHAT.adapterId}
        prefillText={QUEUED_TEXT}
        isEditing
        onCancelEdit={() => {}}
      />
    </View>
  );
}
