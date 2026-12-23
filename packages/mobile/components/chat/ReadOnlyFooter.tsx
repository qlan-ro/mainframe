import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';

const DELEGATED = 'Delegated task transcript · read-only. The agent that started it drives this chat.';

/** Stands in for the composer in a chat that takes no message. A delegated task's parent agent drives it. */
export function ReadOnlyFooter({ note = DELEGATED, children }: { note?: string; children?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <View
      testID="chat-read-only-note"
      style={{
        paddingHorizontal: 24,
        paddingTop: 12,
        paddingBottom: Math.max(insets.bottom, 12),
        alignItems: 'center',
        gap: 8,
      }}
    >
      <Text style={{ color: t.text3, fontSize: 13, textAlign: 'center' }}>{note}</Text>
      {children}
    </View>
  );
}
