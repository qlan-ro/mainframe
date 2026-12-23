import { View, ScrollView, Pressable } from 'react-native';
import { Text } from './ui/text';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../theme/tokens';

interface FilterPillsProps {
  filters?: string[];
  options?: readonly { id: string; label: string }[];
  active: string | ReadonlySet<string>;
  onSelect: (filter: string) => void;
  scrollable?: boolean;
  testID?: string;
}

/** The room around a row of pills, so that each takes taps on 44 pt. A scroll view takes none outside itself. */
const PILL_SLOP = { top: 6, bottom: 6 };

export function FilterPills({
  filters = [],
  options,
  active,
  onSelect,
  scrollable,
  testID = 'filter-pills',
}: FilterPillsProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  const pills = (options ?? filters.map((id) => ({ id, label: id }))).map(({ id, label }) => {
    const on = typeof active === 'string' ? active === id : active.has(id);
    return (
      <Pressable
        key={id}
        testID={`${testID}-${id}`}
        onPress={() => onSelect(id)}
        accessibilityRole="button"
        accessibilityState={{ selected: on }}
        hitSlop={PILL_SLOP}
        style={{
          paddingHorizontal: 13,
          paddingVertical: 7,
          borderRadius: 999,
          backgroundColor: on ? t.text : t.content,
          borderWidth: on ? 0 : 0.5,
          borderColor: t.border,
        }}
      >
        <Text
          style={{
            fontSize: 13,
            lineHeight: 18,
            fontWeight: '600',
            color: on ? t.content : t.text2,
          }}
        >
          {label}
        </Text>
      </Pressable>
    );
  });

  if (scrollable) {
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 7, paddingHorizontal: 16, paddingVertical: 6, alignItems: 'center' }}
        keyboardShouldPersistTaps="handled"
      >
        {pills}
      </ScrollView>
    );
  }

  return (
    <View className="flex-row items-center" style={{ gap: 7, paddingHorizontal: 16, paddingVertical: 4 }}>
      {pills}
    </View>
  );
}
