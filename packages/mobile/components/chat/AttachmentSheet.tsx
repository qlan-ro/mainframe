import { View, Pressable } from 'react-native';
import { Text } from '../ui/text';
import { Image as ImageIcon, Camera, FileText } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { Sheet } from '../ui/sheet';

interface AttachmentSheetProps {
  visible: boolean;
  onClose: () => void;
  onPickPhoto: () => void;
  onOpenCamera: () => void;
  /** Left out where files can't be attached: the tile is not shown. */
  onPickFiles?: () => void;
}

function AttachTile({
  icon: Icon,
  label,
  onPress,
  testID,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  testID: string;
}) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      className="flex-1 items-center justify-center"
      style={{
        gap: 8,
        paddingTop: 16,
        paddingBottom: 13,
        borderRadius: 13,
        backgroundColor: t.content,
        borderWidth: 0.5,
        borderColor: t.border,
      }}
    >
      <Icon size={24} color={t.accent} />
      <Text style={{ color: t.text2, fontSize: 13, fontWeight: '500' }}>{label}</Text>
    </Pressable>
  );
}

export function AttachmentSheet({ visible, onClose, onPickPhoto, onOpenCamera, onPickFiles }: AttachmentSheetProps) {
  const handle = (fn: () => void) => () => {
    fn();
    onClose();
  };

  return (
    <Sheet visible={visible} onClose={onClose} testID="attachment-sheet">
      <View className="flex-row" style={{ gap: 14, paddingHorizontal: 24, paddingTop: 6 }}>
        <AttachTile testID="attachment-sheet-library" icon={ImageIcon} label="Photos" onPress={handle(onPickPhoto)} />
        <AttachTile testID="attachment-sheet-camera" icon={Camera} label="Camera" onPress={handle(onOpenCamera)} />
        {onPickFiles ? (
          <AttachTile testID="attachment-sheet-files" icon={FileText} label="Files" onPress={handle(onPickFiles)} />
        ) : null}
      </View>
    </Sheet>
  );
}
