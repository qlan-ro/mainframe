import { useEffect } from 'react';
import { View } from 'react-native';
import { ChatHeader } from '../../components/chat/ChatHeader';
import { MessageList } from '../../components/chat/MessageList';
import { Composer } from '../../components/chat/Composer';
import { PermissionCardRouter } from '../../components/chat/PermissionCardRouter';
import { useChatsStore } from '../../store/chats';
import { MV_CHAT, MV_CHAT_QUESTION_MESSAGES, MV_QUESTION_REQUEST } from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

export default function GalleryQuestion() {
  useForceColorScheme('light');

  useEffect(() => {
    useChatsStore.getState().addChat(MV_CHAT);
    return () => useChatsStore.getState().removeChat(MV_CHAT.id);
  }, []);

  if (!__DEV__) return null;

  return (
    <View testID="gallery-question" className="flex-1 bg-mv-window-bg">
      <ChatHeader chat={MV_CHAT} isWorking />
      <MessageList messages={MV_CHAT_QUESTION_MESSAGES} chatAdapterId={MV_CHAT.adapterId} isWorking />
      <PermissionCardRouter request={MV_QUESTION_REQUEST} onRespond={() => {}} />
      <Composer
        isWorking
        onSend={() => {}}
        chatId={MV_CHAT.id}
        projectId={MV_CHAT.projectId}
        adapterId={MV_CHAT.adapterId}
      />
    </View>
  );
}
