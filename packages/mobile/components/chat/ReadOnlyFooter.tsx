import { View } from 'react-native';
import { Text } from '../ui/text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColorScheme } from 'nativewind';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';

/** Stands in for the composer on a delegated task's chat: its parent agent drives it. */
export function ReadOnlyFooter() {
  const insets = useSafeAreaInsets();
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <View
      testID="chat-read-only-note"
      style={{
        paddingHorizontal: 24,
        paddingTop: 12,
        paddingBottom: Math.max(insets.bottom, 12),
        alignItems: 'center',
      }}
    >
      <Text style={{ color: t.text3, fontSize: 13, textAlign: 'center' }}>
        Delegated task transcript · read-only. The agent that started it drives this chat.
      </Text>
    </View>
  );
}
