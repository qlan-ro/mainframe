import { useEffect } from 'react';
import { View } from 'react-native';
import { ChatHeader } from '../../components/chat/ChatHeader';
import { Composer } from '../../components/chat/Composer';
import { ComposerSheets } from '../../components/chat/composer/ComposerSheets';
import { useChatsStore } from '../../store/chats';
import { MV_CHAT } from '../../gallery/fixtures';
import { composerDraftKey } from '../../store/composer-drafts';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';
import { MV_COMPOSER_CONFIG } from './chat-model';

export default function GalleryChatPerm() {
  useForceColorScheme('light');

  useEffect(() => {
    useChatsStore.getState().addChat(MV_CHAT);
    return () => useChatsStore.getState().removeChat(MV_CHAT.id);
  }, []);

  if (!__DEV__) return null;

  return (
    <View testID="gallery-chat-perm" className="flex-1 bg-mv-window-bg">
      <ChatHeader chat={MV_CHAT} isWorking={false} />
      <View className="flex-1" />
      <Composer
        onSend={() => {}}
        draftKey={composerDraftKey(null, 'gallery')}
        chatId={MV_CHAT.id}
        projectId={MV_CHAT.projectId}
        adapterId={MV_CHAT.adapterId}
      />
      <ComposerSheets config={MV_COMPOSER_CONFIG} active="perm" onClose={() => {}} testID="gallery-chat-perm-sheet" />
    </View>
  );
}
