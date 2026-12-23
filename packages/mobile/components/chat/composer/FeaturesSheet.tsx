import { View, Switch } from 'react-native';
import { Text } from '../../ui/text';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../../../theme/tokens';
import { SheetRow } from '../../ui/sheet-row';
import type { ComposerConfig } from './useComposerConfig';

interface FeaturesSheetBodyProps {
  config: ComposerConfig;
  testID?: string;
}

export function FeaturesSheetBody({ config, testID = 'features-sheet' }: FeaturesSheetBodyProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <View className="mx-4 mb-[22px]">
      <View className="overflow-hidden rounded-r13 border-hairline border-mv-border bg-mv-content">
        {config.features.map((f, i) => (
          <SheetRow
            key={f.key}
            testID={`${testID}-toggle-${f.key}`}
            first={i === 0}
            title={f.label}
            note={f.note}
            checked={f.on}
            onPress={() => config.setFeature(f.key, !f.on)}
            right={
              <Switch
                value={f.on}
                onValueChange={(next) => config.setFeature(f.key, next)}
                trackColor={{ true: t.accent, false: t.chipBg }}
              />
            }
          />
        ))}
      </View>
      <Text className="px-4 pt-[7px] text-mv-13 text-mv-text-3">
        Optional model behaviors. Only features the selected model supports appear here.
      </Text>
    </View>
  );
}
