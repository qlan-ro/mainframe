import { View, Pressable } from 'react-native';
import { Text } from '../../ui/text';
import { Check } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import type { EffortLevel } from '@qlan-ro/mainframe-types';
import { MV_DARK, MV_LIGHT } from '../../../theme/tokens';
import { EffortSegmented } from './EffortSegmented';
import type { CatalogModel } from './config-data';
import type { ModelEffort } from './useComposerConfig';

interface ModelRowProps {
  model: CatalogModel;
  first: boolean;
  selected: boolean;
  effort: ModelEffort | null;
  onSelect: () => void;
  onSetEffort: (effort: EffortLevel) => void;
  testID?: string;
}

/** A model row; the selected row reveals its effort picker underneath. */
export function ModelRow({ model, first, selected, effort, onSelect, onSetEffort, testID }: ModelRowProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  return (
    <>
      {!first ? <View className="h-hairline bg-mv-hairline" style={{ marginLeft: 16 }} /> : null}
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        onPress={onSelect}
        className="flex-row items-center"
        style={{ gap: 12, paddingVertical: 9, paddingHorizontal: 16, minHeight: 44 }}
      >
        <Text
          numberOfLines={1}
          className="text-mv-text"
          style={{ flex: 1, minWidth: 0, fontSize: 16, fontWeight: selected ? '600' : '500', letterSpacing: -0.2 }}
        >
          {model.label}
        </Text>
        {selected ? <Check size={19} color={t.accent} /> : null}
      </Pressable>
      {selected && effort ? (
        <EffortSegmented
          efforts={model.supportedEfforts}
          value={effort.value}
          locked={effort.locked}
          onSelect={onSetEffort}
          testID={`${testID}-effort`}
        />
      ) : null}
    </>
  );
}
