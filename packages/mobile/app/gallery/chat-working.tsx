import { useEffect } from 'react';
import { View } from 'react-native';
import { ChatHeader } from '../../components/chat/ChatHeader';
import { MessageList } from '../../components/chat/MessageList';
import { Composer } from '../../components/chat/Composer';
import { useChatsStore } from '../../store/chats';
import { MV_CHAT, MV_CHAT_WORKING_MESSAGES } from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

/** Seeds the fixture chat into `useChatsStore` so real chat-screen components
 * (which read chat config via hooks, not props) resolve it like the live app does. */
function useSeedChat() {
  useEffect(() => {
    useChatsStore.getState().addChat(MV_CHAT);
    return () => useChatsStore.getState().removeChat(MV_CHAT.id);
  }, []);
}

export default function GalleryChatWorking() {
  useForceColorScheme('light');
  useSeedChat();

  if (!__DEV__) return null;

  return (
    <View testID="gallery-chat-working" className="flex-1 bg-mv-window-bg">
      <ChatHeader chat={MV_CHAT} isWorking />
      <MessageList messages={MV_CHAT_WORKING_MESSAGES} chatAdapterId={MV_CHAT.adapterId} isWorking />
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
