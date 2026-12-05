import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { Chat } from '@qlan-ro/mainframe-types';
import { BottomSheetTextInput } from '@gorhom/bottom-sheet';
import { Sheet, SheetTitle } from '../ui/sheet';
import { Btn } from '../ui/btn';
import { renameSession } from '../../lib/rename-session';

interface RenameSessionSheetProps {
  visible: boolean;
  chat: Chat | null;
  onClose: () => void;
}

export function RenameSessionSheet({ visible, chat, onClose }: RenameSessionSheetProps) {
  const [title, setTitle] = useState('');

  useEffect(() => {
    if (visible && chat) setTitle(chat.title ?? '');
  }, [visible, chat]);

  const handleSave = () => {
    if (!chat) return;
    renameSession(chat, title);
    onClose();
  };

  return (
    <Sheet visible={visible} onClose={onClose} testID="rename-session-sheet">
      <SheetTitle title="Rename session" onClose={onClose} testID="rename-session-sheet-title" />
      {chat ? (
        <View className="flex-1 px-5">
          <View className="mt-4 rounded-r11 border-2 border-mv-accent bg-mv-content px-4 py-[13px]">
            <BottomSheetTextInput
              testID="rename-session-sheet-input"
              className="text-mv-17 text-mv-text"
              value={title}
              onChangeText={setTitle}
              autoFocus
              autoCorrect={false}
              returnKeyType="done"
              onSubmitEditing={handleSave}
            />
          </View>
          <View className="mt-5">
            <Btn testID="rename-session-sheet-save" kind="primary" onPress={handleSave} disabled={!title.trim()}>
              Save
            </Btn>
          </View>
        </View>
      ) : null}
    </Sheet>
  );
}
