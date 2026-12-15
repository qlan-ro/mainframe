import { View } from 'react-native';
import { useUniwind } from 'uniwind';
import { Text } from '../ui/text';
import { MV_ADAPTERS, MV_DARK, MV_LIGHT, hexAlpha } from '../../theme/tokens';
import { useNow } from '../../hooks/useNow';
import { deriveWarningWindow, formatRelativeReset, formatUsedPercent } from '../../lib/quota-format';
import { useQuotaStore } from '../../store/quota';

/**
 * A small pill above the transcript when the chat's provider is nearing a plan
 * limit (75%+ amber, 90%+ red). Below that it renders nothing; the full picture lives in
 * Settings → Usage. Never intercepts touches.
 */
export function ChatQuotaPill({ adapterId }: { adapterId: string | undefined }) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const quota = useQuotaStore((s) => (adapterId ? s.byId[adapterId] : undefined));
  const now = useNow();
  const warning = deriveWarningWindow(quota, now);
  if (!adapterId || !warning) return null;

  const color = warning.severity === 'red' ? t.red : t.amber;
  const percent = formatUsedPercent(warning.usedPercent);
  const reset = formatRelativeReset(warning.resetsAt, now);
  const name = adapterId === 'agy' ? 'Google' : (MV_ADAPTERS[adapterId]?.label ?? adapterId);
  const period = adapterId === 'agy' ? warning.label : warning.tag;
  const caption = reset ? `${period} ${percent}% · resets ${reset}` : `${period} ${percent}%`;

  return (
    <View pointerEvents="none" className="items-center py-2">
      <View
        testID="chat-quota-pill"
        accessible
        accessibilityLabel={`${name} ${warning.label} limit ${percent}% used${reset ? `, resets in ${reset}` : ''}${warning.stale ? ', may be out of date' : ''}`}
        className="flex-row items-center gap-1.5 rounded-full px-2.5 py-1"
        style={{ backgroundColor: hexAlpha(color, 0.14) }}
      >
        <View className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: color }} />
        <Text className="text-mv-12 font-semibold" style={{ color }}>
          {caption}
        </Text>
      </View>
    </View>
  );
}
