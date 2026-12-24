import { View, Pressable } from 'react-native';
import { Text } from '../../ui/text';
import { Check, X } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT, hexAlpha } from '../../../theme/tokens';

/** Amber "Editing queued message" strip shown atop the composer card during a queued-edit. */
export function EditingBanner({ onCancel }: { onCancel: () => void }) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  return (
    <View
      className="flex-row items-center"
      style={{
        gap: 7,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderBottomWidth: 0.5,
        borderBottomColor: t.hairline,
        borderTopLeftRadius: 18,
        borderTopRightRadius: 18,
        backgroundColor: hexAlpha(t.amber, 0.0625),
      }}
    >
      <Check size={13} color={t.amber} />
      <Text style={{ color: t.text, fontSize: 12.5, fontWeight: '600' }}>Editing queued message</Text>
      <Text style={{ color: t.text3, fontSize: 11.5 }}>· stays queued</Text>
      <View style={{ flex: 1 }} />
      <Pressable
        testID="composer-cancel-edit"
        accessibilityRole="button"
        accessibilityLabel="Cancel editing"
        hitSlop={15}
        onPress={onCancel}
      >
        <X size={15} color={t.text3} />
      </Pressable>
    </View>
  );
}
