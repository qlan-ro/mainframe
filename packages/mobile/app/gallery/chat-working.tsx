import { useEffect } from 'react';
import { View } from 'react-native';
import { ChatHeader } from '../../components/chat/ChatHeader';
import { Composer } from '../../components/chat/Composer';
import { useChatsStore } from '../../store/chats';
import { MV_CHAT } from '../../gallery/fixtures';
import { composerDraftKey } from '../../store/composer-drafts';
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
      <View className="flex-1" />
      <Composer
        isWorking
        onSend={() => {}}
        draftKey={composerDraftKey(null, 'gallery')}
        chatId={MV_CHAT.id}
        projectId={MV_CHAT.projectId}
        adapterId={MV_CHAT.adapterId}
      />
    </View>
  );
}
