import { View, Pressable } from 'react-native';
import { Text } from '../../ui/text';
import { Quote, X } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT, hexAlpha } from '../../../theme/tokens';

/** Preview of the text the next send will quote, shown atop the composer card. */
export function QuotePill({ quote, onDismiss }: { quote: string; onDismiss: () => void }) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  return (
    <View
      testID="composer-quote-pill"
      className="flex-row items-center"
      style={{
        gap: 7,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderBottomWidth: 0.5,
        borderBottomColor: t.hairline,
        borderTopLeftRadius: 18,
        borderTopRightRadius: 18,
        backgroundColor: hexAlpha(t.accent, 0.0625),
      }}
    >
      <Quote size={13} color={t.accent} />
      <Text numberOfLines={1} style={{ flex: 1, color: t.text3, fontSize: 12.5 }}>
        {quote}
      </Text>
      <Pressable
        testID="composer-cancel-quote"
        accessibilityRole="button"
        accessibilityLabel="Remove quote"
        hitSlop={15}
        onPress={onDismiss}
      >
        <X size={15} color={t.text3} />
      </Pressable>
    </View>
  );
}
