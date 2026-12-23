import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/text';
import { BottomSheetTextInput } from '@gorhom/bottom-sheet';
import { Sheet, SheetTitle } from '../ui/sheet';
import { Btn } from '../ui/btn';
import { ServerChip } from '../ui/chips';
import { useServersStore, type Server } from '../../store/servers';

interface RenameSheetProps {
  visible: boolean;
  server: Server | null;
  onClose: () => void;
}

export function RenameSheet({ visible, server, onClose }: RenameSheetProps) {
  const renameServer = useServersStore((s) => s.renameServer);
  const [label, setLabel] = useState('');

  useEffect(() => {
    if (visible && server) setLabel(server.label);
  }, [visible, server]);

  const handleSave = () => {
    if (!server) return;
    const trimmed = label.trim();
    if (trimmed) renameServer(server.id, trimmed);
    onClose();
  };

  return (
    <Sheet visible={visible} onClose={onClose} testID="rename-sheet">
      <SheetTitle title="Rename worker" onClose={onClose} testID="rename-sheet-title" />
      {server ? (
        <View className="flex-1 px-5">
          <View className="mb-4 flex-row items-center gap-3">
            <ServerChip d={server} size={40} testID="rename-sheet-chip" />
            <Text numberOfLines={2} className="min-w-0 flex-1 font-mono text-mv-12 text-mv-text-3">
              {server.host}
            </Text>
          </View>
          <View className="rounded-r11 border-2 border-mv-accent bg-mv-content px-4 py-[13px]">
            <BottomSheetTextInput
              testID="rename-sheet-input"
              accessibilityLabel="Worker name"
              className="text-mv-17 text-mv-text"
              value={label}
              onChangeText={setLabel}
              autoFocus
              autoCorrect={false}
              returnKeyType="done"
              onSubmitEditing={handleSave}
            />
          </View>
          <View className="mt-5">
            <Btn testID="rename-sheet-save" kind="primary" onPress={handleSave} disabled={!label.trim()}>
              Save
            </Btn>
          </View>
        </View>
      ) : null}
    </Sheet>
  );
}
