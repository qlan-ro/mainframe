import type { ReactNode } from 'react';
import { View, Pressable } from 'react-native';
import { Text } from './text';
import { Check } from 'lucide-react-native';
import { useColorScheme } from 'nativewind';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';

interface SheetRowProps {
  title: string;
  note?: string;
  right?: ReactNode;
  leading?: ReactNode;
  selected?: boolean;
  first?: boolean;
  onPress?: () => void;
  testID?: string;
}

export function SheetRow({ title, note, right, leading, selected, first, onPress, testID }: SheetRowProps) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  return (
    <>
      {!first ? <View className="h-hairline bg-mv-hairline" style={{ marginLeft: leading ? 52 : 16 }} /> : null}
      <Pressable
        testID={testID}
        onPress={onPress}
        className="flex-row items-center"
        style={{ gap: 12, paddingVertical: 13, paddingHorizontal: 16, minHeight: 30 }}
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
        {selected ? <Check size={20} color={t.accent} /> : (right ?? null)}
      </Pressable>
    </>
  );
}
