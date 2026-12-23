import { View, Pressable } from 'react-native';
import { Text } from '../../ui/text';
import { Lock } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import type { EffortLevel } from '@qlan-ro/mainframe-types';
import { MV_DARK, MV_LIGHT } from '../../../theme/tokens';
import { EFFORT_LABELS } from './config-data';

interface EffortSegmentedProps {
  efforts: EffortLevel[];
  value: EffortLevel | null;
  locked: boolean;
  onSelect: (effort: EffortLevel) => void;
  testID?: string;
}

/** Inline effort picker revealed under the selected model row (replaces the desktop flyout). */
export function EffortSegmented({
  efforts,
  value,
  locked,
  onSelect,
  testID = 'effort-segmented',
}: EffortSegmentedProps) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;

  return (
    <View style={{ paddingHorizontal: 16, paddingBottom: 12, paddingTop: 2 }}>
      <View className="flex-row flex-wrap" style={{ gap: 6 }}>
        {efforts.map((e) => {
          const active = e === value;
          return (
            <Pressable
              key={e}
              testID={`${testID}-${e}`}
              accessibilityRole="button"
              accessibilityLabel={`${EFFORT_LABELS[e]} effort`}
              accessibilityState={{ selected: active, disabled: locked }}
              hitSlop={{ top: 7, bottom: 7 }}
              disabled={locked}
              onPress={() => onSelect(e)}
              style={{
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: 999,
                backgroundColor: active ? t.accent : t.chipBg,
                opacity: locked && !active ? 0.4 : 1,
              }}
            >
              <Text style={{ fontSize: 14, fontWeight: '600', color: active ? t.onAccent : t.text2 }}>
                {EFFORT_LABELS[e]}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {locked ? <LockNote color={t.text3} /> : null}
    </View>
  );
}

function LockNote({ color }: { color: string }) {
  return (
    <View className="flex-row items-center" style={{ gap: 5, paddingTop: 8 }}>
      <Lock size={12} color={color} />
      <Text className="text-mv-text-3" style={{ fontSize: 12.5 }}>
        Ultracode pins effort to Extra-high.
      </Text>
    </View>
  );
}
