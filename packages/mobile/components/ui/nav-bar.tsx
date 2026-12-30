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
  /** The page under a large title is scrolled down: the title is small and in the middle. */
  compact?: boolean;
  back?: boolean | string;
  onBackPress?: () => void;
  trailing?: ReactNode;
  sub?: string;
  testID?: string;
}

export function NavBarChrome({ children }: { children: ReactNode }) {
  const { top: insetTop } = useSafeAreaInsets();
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

function BackButton({ label, onPress, testID }: { label: string; onPress?: () => void; testID: string }) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      className="min-h-11 flex-row items-center gap-0.5 px-1.5 py-1.5"
    >
      <ChevronLeft size={24} strokeWidth={2.5} color={t.accent} />
      <Text className="text-mv-17 text-mv-accent">{label}</Text>
    </Pressable>
  );
}

export function NavBar({ title, large, compact, back, onBackPress, trailing, sub, testID = 'nav-bar' }: NavBarProps) {
  return (
    <NavBarChrome>
      {back || trailing ? (
        <View className="min-h-11 flex-row items-center justify-between px-2.5">
          {back ? (
            <BackButton testID={`${testID}-back`} label={back === true ? 'Back' : back} onPress={onBackPress} />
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
      {large && compact ? (
        <View className="h-11 items-center justify-center">
          <Text testID={`${testID}-title`} accessibilityRole="header" className="text-mv-17 font-semibold text-mv-text">
            {title}
          </Text>
        </View>
      ) : large ? (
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
