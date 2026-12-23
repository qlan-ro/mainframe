import type { ReactNode } from 'react';
import { View, Pressable, Platform } from 'react-native';
import { Text } from './text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import { useUniwind } from 'uniwind';
import { ChevronLeft } from 'lucide-react-native';
import { MV_LIGHT, MV_DARK } from '../../theme/tokens';

interface NavBarProps {
  title?: string;
  large?: boolean;
  back?: boolean | string;
  onBackPress?: () => void;
  trailing?: ReactNode;
  sub?: string;
  testID?: string;
}

function NavBarChrome({ children, insetTop }: { children: ReactNode; insetTop: number }) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const tinted = (
    <View
      style={{ paddingTop: insetTop, backgroundColor: t.glass, borderBottomWidth: 0.5, borderBottomColor: t.border }}
    >
      {children}
    </View>
  );

  if (Platform.OS !== 'ios') {
    return tinted;
  }
  return (
    <BlurView intensity={40} tint={colorScheme === 'dark' ? 'dark' : 'light'} style={{ overflow: 'hidden' }}>
      {tinted}
    </BlurView>
  );
}

export function NavBar({ title, large, back, onBackPress, trailing, sub, testID = 'nav-bar' }: NavBarProps) {
  const { theme: colorScheme } = useUniwind();
  const insets = useSafeAreaInsets();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  return (
    <NavBarChrome insetTop={insets.top}>
      {back || trailing ? (
        <View className="min-h-11 flex-row items-center justify-between px-2.5">
          {back ? (
            <Pressable
              testID={`${testID}-back`}
              accessibilityRole="button"
              onPress={onBackPress}
              className="min-h-11 flex-row items-center gap-0.5 px-1.5 py-1.5"
            >
              <ChevronLeft size={24} strokeWidth={2.5} color={t.accent} />
              <Text className="text-mv-17 text-mv-accent">{back === true ? 'Back' : back}</Text>
            </Pressable>
          ) : (
            <View className="w-2" />
          )}
          {!large && title ? (
            // Overlays the back button and trailing slot — must not eat their taps.
            <View className="absolute left-20 right-20 items-center" pointerEvents="none">
              <Text accessibilityRole="header" numberOfLines={1} className="text-mv-17 font-semibold text-mv-text">
                {title}
              </Text>
              {sub ? (
                <Text numberOfLines={1} className="mt-px text-mv-12 text-mv-text-3">
                  {sub}
                </Text>
              ) : null}
            </View>
          ) : null}
          <View className="flex-row items-center gap-2 pr-1.5">{trailing}</View>
        </View>
      ) : null}
      {large ? (
        <View className="flex-row items-end justify-between px-5 pb-2 pt-0.5">
          <Text
            testID={`${testID}-title`}
            accessibilityRole="header"
            className="text-mv-34 font-bold text-mv-text"
            style={{ letterSpacing: -0.4 }}
          >
            {title}
          </Text>
        </View>
      ) : null}
    </NavBarChrome>
  );
}
