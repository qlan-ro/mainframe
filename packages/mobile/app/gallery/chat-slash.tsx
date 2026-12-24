import { useEffect } from 'react';
import { View } from 'react-native';
import { ChatHeader } from '../../components/chat/ChatHeader';
import { Composer } from '../../components/chat/Composer';
import { ContextPickerList } from '../../components/chat/ContextPickerList';
import { useChatsStore } from '../../store/chats';
import { MV_CHAT, MV_SLASH_ITEMS } from '../../gallery/fixtures';
import { composerDraftKey } from '../../store/composer-drafts';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

/**
 * The slash popover is driven by `Composer`'s internal `useContextPicker` (text
 * state), so this page composes the same exported `ContextPickerList` it uses
 * with fixture items to pin the popover open.
 */
export default function GalleryChatSlash() {
  useForceColorScheme('light');

  useEffect(() => {
    useChatsStore.getState().addChat(MV_CHAT);
    return () => useChatsStore.getState().removeChat(MV_CHAT.id);
  }, []);

  if (!__DEV__) return null;

  return (
    <View testID="gallery-chat-slash" className="flex-1 bg-mv-window-bg">
      <ChatHeader chat={MV_CHAT} isWorking={false} />
      <View className="flex-1" />
      <ContextPickerList items={MV_SLASH_ITEMS} onSelect={() => {}} />
      <Composer
        onSend={() => {}}
        draftKey={composerDraftKey(null, 'gallery')}
        chatId={MV_CHAT.id}
        projectId={MV_CHAT.projectId}
        adapterId={MV_CHAT.adapterId}
      />
    </View>
  );
}
