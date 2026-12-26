import { View, Pressable } from 'react-native';
import { Text } from '../../ui/text';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../../../theme/tokens';

interface Props {
  onCancel?: () => void;
  onSave: () => void;
  disabled?: boolean;
}

const button = {
  fontSize: 15,
  fontWeight: '600',
  paddingVertical: 8,
  paddingHorizontal: 12,
  borderRadius: 9,
  overflow: 'hidden',
} as const;

export function EditingBanner({ onCancel, onSave, disabled }: Props) {
  const { theme } = useUniwind();
  const t = theme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <View className="flex-row items-center" style={{ paddingLeft: 16, paddingRight: 8, gap: 8 }}>
      <Text style={{ flex: 1, color: t.text3, fontSize: 12 }}>Editing queued message</Text>
      <Pressable
        testID="composer-cancel-edit"
        accessibilityRole="button"
        onPress={onCancel}
        className="min-h-11 justify-center"
      >
        <Text style={{ ...button, color: t.text, backgroundColor: t.chipBg }}>Cancel</Text>
      </Pressable>
      <Pressable
        testID="composer-send"
        accessibilityRole="button"
        onPress={onSave}
        disabled={disabled}
        className="min-h-11 justify-center"
      >
        <Text style={{ ...button, color: t.onAccent, backgroundColor: t.accent, opacity: disabled ? 0.45 : 1 }}>
          Save
        </Text>
      </Pressable>
    </View>
  );
}
