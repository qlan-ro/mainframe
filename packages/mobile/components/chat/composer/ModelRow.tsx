import { View, Pressable } from 'react-native';
import { Text } from '../../ui/text';
import { Check } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../../../theme/tokens';
import type { CatalogModel } from './config-data';

interface ModelRowProps {
  model: CatalogModel;
  /** A few words on what it is good for. */
  purpose?: string;
  first: boolean;
  selected: boolean;
  onSelect: () => void;
  testID?: string;
}

export function ModelRow({ model, purpose, first, selected, onSelect, testID }: ModelRowProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  return (
    <>
      {!first ? <View className="h-hairline bg-mv-hairline" style={{ marginLeft: 16 }} /> : null}
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={purpose ? `${model.label}, ${purpose}` : model.label}
        accessibilityState={{ selected }}
        onPress={onSelect}
        className="min-h-12 flex-row items-center gap-3 px-4 py-2"
      >
        <Text
          numberOfLines={2}
          className={`text-mv-16 font-medium text-mv-text ${purpose ? 'min-w-24 max-w-[45%] shrink-0' : 'min-w-0 flex-1'}`}
        >
          {model.label}
        </Text>
        {purpose ? (
          <Text numberOfLines={2} className="min-w-0 flex-1 text-mv-14 text-mv-text-3">
            {purpose}
          </Text>
        ) : null}
        <View className="w-5">{selected ? <Check size={19} color={t.accent} /> : null}</View>
      </Pressable>
    </>
  );
}
