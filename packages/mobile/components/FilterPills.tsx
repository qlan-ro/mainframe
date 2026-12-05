import { View, ScrollView, Pressable } from 'react-native';
import { Text } from './ui/text';
import { useColorScheme } from 'nativewind';
import { MV_DARK, MV_LIGHT } from '../theme/tokens';

interface FilterPillsProps {
  filters: string[];
  active: string;
  onSelect: (filter: string) => void;
  scrollable?: boolean;
  testID?: string;
}

export function FilterPills({ filters, active, onSelect, scrollable, testID = 'filter-pills' }: FilterPillsProps) {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  const pills = filters.map((filter) => {
    const on = active === filter;
    return (
      <Pressable
        key={filter}
        testID={`${testID}-${filter}`}
        onPress={() => onSelect(filter)}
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
            color: on ? (t.name === 'dark' ? t.windowBg : 'white') : t.text2,
          }}
        >
          {filter}
        </Text>
      </Pressable>
    );
  });

  if (scrollable) {
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 7, paddingHorizontal: 16, paddingVertical: 4, alignItems: 'center' }}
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
