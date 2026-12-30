import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { Text } from '../ui/text';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';

const BUTTON_SIZE = 44;

export function useHeaderTheme() {
  const { theme } = useUniwind();
  return theme === 'dark' ? MV_DARK : MV_LIGHT;
}

/** The bar over a chat or a page of it: a button's width each side keeps the title in the middle. */
export function HeaderFrame({ left, right, children }: { left?: ReactNode; right?: ReactNode; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const t = useHeaderTheme();
  return (
    <View
      style={{
        paddingTop: insets.top + 6,
        backgroundColor: t.windowBg,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: t.hairline,
      }}
    >
      <View className="min-h-11 flex-row items-center px-2">
        {left !== undefined && <View style={{ width: BUTTON_SIZE }}>{left}</View>}
        {children}
        <View style={{ width: BUTTON_SIZE }}>{right}</View>
      </View>
    </View>
  );
}

export function BackButton({ onPress }: { onPress: () => void }) {
  const t = useHeaderTheme();
  return (
    <Pressable
      testID="chat-header-back"
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Back"
      className="h-11 w-11 items-center justify-center"
    >
      <ChevronLeft size={24} strokeWidth={2.5} color={t.accentInk} />
    </Pressable>
  );
}

/** The conversation a sub-agent or a delegated task works for. */
export function ParentLine({ title }: { title: string }) {
  return (
    <Text testID="chat-header-parent" numberOfLines={1} className="text-center text-mv-12 text-mv-text-2">
      in {title}
    </Text>
  );
}
