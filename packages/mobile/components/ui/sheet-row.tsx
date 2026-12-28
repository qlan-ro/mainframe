import type { ReactNode } from 'react';
import { View, Pressable, Switch } from 'react-native';
import { Text } from './text';
import { Check } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';

interface SheetRowProps {
  title: string;
  note?: string;
  right?: ReactNode;
  /** A control of its own beside the row. Inside the row, a screen reader could not reach it. */
  action?: ReactNode;
  /** Set on a row that switches something: whether it is on. */
  checked?: boolean;
  leading?: ReactNode;
  selected?: boolean;
  first?: boolean;
  onPress?: () => void;
  testID?: string;
}

export function SheetRow(props: SheetRowProps) {
  const { title, note, right, action, checked, leading, selected, first, onPress, testID } = props;
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  return (
    <>
      {!first ? <View className="h-hairline bg-mv-hairline" style={{ marginLeft: leading ? 52 : 16 }} /> : null}
      <View className="flex-row items-center" style={{ paddingRight: action ? 16 : 0 }}>
        <Pressable
          testID={testID}
          accessibilityRole={checked === undefined ? 'button' : 'switch'}
          accessibilityState={checked === undefined ? { selected } : { checked }}
          onPress={onPress}
          className="min-w-0 flex-1 flex-row items-center"
          style={{ gap: 12, paddingVertical: 13, paddingHorizontal: 16, minHeight: 44 }}
        >
          {leading ?? null}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text
              className="text-mv-text"
              style={{ fontSize: 17, fontWeight: selected ? '600' : '500', letterSpacing: -0.2 }}
            >
              {title}
            </Text>
            {note ? (
              <Text className="text-mv-text-3" style={{ fontSize: 13.5, marginTop: 2, lineHeight: 17 }}>
                {note}
              </Text>
            ) : null}
          </View>
          {checked !== undefined ? (
            <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <Switch accessible={false} value={checked} trackColor={{ true: t.accent, false: t.chipBg }} />
            </View>
          ) : selected ? (
            <Check size={20} color={t.accent} />
          ) : (
            (right ?? null)
          )}
        </Pressable>
        {action}
      </View>
    </>
  );
}
