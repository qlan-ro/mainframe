import { View, Pressable, Platform } from 'react-native';
import { Text } from './text';
import { BlurView } from 'expo-blur';
import { useUniwind } from 'uniwind';
import type { LucideIcon } from 'lucide-react-native';
import { MV_LIGHT, MV_DARK, MV_SHADOWS } from '../../theme/tokens';

export interface TabBarItem {
  key: string;
  icon: LucideIcon;
  label: string;
  focused: boolean;
  onPress: () => void;
}

interface TabBarProps {
  items: TabBarItem[];
  /** Only the open tab shows, as one button at the left, until `onUnfold`. */
  folded?: boolean;
  onUnfold?: () => void;
  testID?: string;
}

export function TabBar({ items, folded, onUnfold, testID = 'tab-bar' }: TabBarProps) {
  const { theme: colorScheme } = useUniwind();
  const dark = colorScheme === 'dark';
  const t = dark ? MV_DARK : MV_LIGHT;

  const shown = folded ? items.filter((item) => item.focused) : items;
  const content = (
    <View
      className="flex-row items-center gap-1 rounded-[26px] p-1"
      style={{ backgroundColor: t.glass, borderWidth: 0.5, borderColor: t.border }}
    >
      {shown.map((item) => {
        const Icon = item.icon;
        return (
          <Pressable
            key={item.key}
            testID={`${testID}-${item.key}`}
            accessibilityRole={folded ? 'button' : 'tab'}
            accessibilityLabel={folded ? `${item.label}, show tabs` : item.label}
            accessibilityState={folded ? { expanded: false } : { selected: item.focused }}
            onPress={folded ? onUnfold : item.onPress}
            className={`h-11 flex-row items-center justify-center gap-[7px] rounded-[22px] ${folded ? 'w-11' : 'px-4'} ${
              item.focused ? 'bg-mv-accent/[0.13]' : ''
            }`}
          >
            <Icon size={19} color={item.focused ? t.accent : t.text3} />
            {/* Fixed like the system's tab bar: larger labels run past the screen edge. */}
            {folded ? null : (
              <Text
                maxFontSizeMultiplier={1}
                className={`text-mv-14 font-semibold ${item.focused ? 'text-mv-accent' : 'text-mv-text-3'}`}
              >
                {item.label}
              </Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );

  return (
    <View
      testID={testID}
      className={`absolute inset-x-0 bottom-6 ${folded ? 'items-start pl-5' : 'items-center'}`}
      pointerEvents="box-none"
    >
      <View
        className="overflow-hidden rounded-[26px]"
        style={{
          shadowColor: MV_SHADOWS[t.name].shadowColor,
          shadowOffset: { width: 0, height: 10 },
          shadowOpacity: dark ? 0.45 : 0.14,
          shadowRadius: 15,
          elevation: 10,
        }}
      >
        {Platform.OS === 'ios' ? (
          <BlurView intensity={40} tint={dark ? 'dark' : 'light'} style={{ overflow: 'hidden', borderRadius: 26 }}>
            {content}
          </BlurView>
        ) : (
          content
        )}
      </View>
    </View>
  );
}
