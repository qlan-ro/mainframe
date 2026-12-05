import { useEffect } from 'react';
import { View } from 'react-native';
import { ChatHeader } from '../../components/chat/ChatHeader';
import { MessageList } from '../../components/chat/MessageList';
import { Composer } from '../../components/chat/Composer';
import { AttachmentSheet } from '../../components/chat/AttachmentSheet';
import { AttachmentThumbs } from '../../components/chat/composer/AttachmentThumbs';
import { useChatsStore } from '../../store/chats';
import { MV_CHAT, MV_CHAT_ATTACH_MESSAGES, MV_ATTACH_IMAGES } from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';

/**
 * `Composer` owns its attachment state internally, so this page composes the
 * same exported presentational pieces it uses (`AttachmentThumbs`/`AttachmentSheet`)
 * with fixture images to pin both the thumb strip and the open sheet on screen.
 */
export default function GalleryChatAttach() {
  useForceColorScheme('light');

  useEffect(() => {
    useChatsStore.getState().addChat(MV_CHAT);
    return () => useChatsStore.getState().removeChat(MV_CHAT.id);
  }, []);

  if (!__DEV__) return null;

  return (
    <View testID="gallery-chat-attach" className="flex-1 bg-mv-window-bg">
      <ChatHeader chat={MV_CHAT} isWorking={false} />
      <MessageList messages={MV_CHAT_ATTACH_MESSAGES} chatAdapterId={MV_CHAT.adapterId} />
      <View style={{ marginBottom: -12 }}>
        <AttachmentThumbs images={MV_ATTACH_IMAGES} onPreview={() => {}} onRemove={() => {}} />
      </View>
      <Composer onSend={() => {}} chatId={MV_CHAT.id} projectId={MV_CHAT.projectId} adapterId={MV_CHAT.adapterId} />
      <AttachmentSheet visible onClose={() => {}} onPickPhoto={() => {}} onOpenCamera={() => {}} />
    </View>
  );
}
