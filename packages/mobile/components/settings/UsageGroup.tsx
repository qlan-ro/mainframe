import { QUOTA_PROVIDERS, visibleQuotaProviders } from '@qlan-ro/mainframe-client-core/side-band/quota';
import { View } from 'react-native';
import { useUniwind } from 'uniwind';
import type { ProviderQuota } from '@qlan-ro/mainframe-types';
import { Text } from '../ui/text';
import { Spin } from '../ui/spin';
import { Group, Divider } from '../ui/group';
import { MV_DARK, MV_LIGHT, hexAlpha, type MVTheme } from '../../theme/tokens';
import { useNow } from '../../hooks/useNow';
import { useFreshness } from '../../lib/fresh-provider-info';
import {
  ageLabel,
  deriveWindowList,
  formatRelativeReset,
  formatUsedPercent,
  trustedWindows,
  type QuotaSeverity,
  type QuotaWindowVm,
} from '../../lib/quota-format';
import { useQuotaStore } from '../../store/quota';

function severityColor(t: MVTheme, severity: QuotaSeverity): string {
  if (severity === 'red') return t.red;
  if (severity === 'amber') return t.amber;
  return t.text;
}

function WindowRow({ providerId, window, now }: { providerId: string; window: QuotaWindowVm; now: number }) {
  const { theme: colorScheme } = useUniwind();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const percent = formatUsedPercent(window.usedPercent);
  const reset = formatRelativeReset(window.resetsAt, now);
  const color = severityColor(t, window.severity);
  return (
    <View
      testID={`settings-usage-window-${providerId}-${window.key}`}
      accessible
      accessibilityLabel={`${window.label}: ${percent}% used, ${reset ? `resets in ${reset}` : 'reset time unknown'}`}
      className="mt-2"
    >
      <View className="flex-row items-baseline justify-between">
        <Text className="min-w-0 shrink pr-2 text-mv-14 text-mv-text-2">{window.label}</Text>
        <Text className="text-mv-14" style={{ color, fontVariant: ['tabular-nums'] }}>
          {`${percent}%`}
          <Text className="text-mv-13 text-mv-text-3">{reset ? `  ·  resets ${reset}` : ''}</Text>
        </Text>
      </View>
      <View className="mt-1 h-1 overflow-hidden rounded-full" style={{ backgroundColor: hexAlpha(t.text, 0.1) }}>
        <View
          className="h-1 rounded-full"
          style={{ width: `${Math.min(100, Math.max(0, window.usedPercent))}%`, backgroundColor: color }}
        />
      </View>
    </View>
  );
}

function ProviderSection({
  id,
  label,
  quota,
  now,
  refreshing,
}: {
  id: string;
  label: string;
  quota: ProviderQuota | undefined;
  now: number;
  refreshing: boolean;
}) {
  const known = quota != null && trustedWindows(quota, now).length > 0;
  return (
    <View testID={`settings-usage-provider-${id}`} className="px-4 py-3">
      <View className="flex-row items-center justify-between">
        <Text className="text-mv-16 font-semibold text-mv-text">{label}</Text>
        {quota ? (
          <View className="flex-row items-center gap-1.5">
            {refreshing && <Spin size={11} testID={`settings-usage-spin-${id}`} />}
            <Text testID={`settings-usage-freshness-${id}`} className="text-mv-12 text-mv-text-3">
              {ageLabel(quota.observedAt, now)}
            </Text>
          </View>
        ) : null}
      </View>
      {known && quota ? (
        deriveWindowList(quota, now).map((w) => <WindowRow key={w.key} providerId={id} window={w} now={now} />)
      ) : (
        <Text testID={`settings-usage-unknown-${id}`} className="mt-1 text-mv-13 text-mv-text-3">
          Quota unknown — no plan quota to report (API-key sign-in, or the data has expired).
        </Text>
      )}
    </View>
  );
}

/**
 * Plan rate-limit headroom per provider, with reset countdowns. Hidden until
 * the daemon has reported quota for at least one provider, so older daemons and API-key setups
 * see nothing.
 */
export function UsageGroup() {
  const byId = useQuotaStore((s) => s.byId);
  const now = useNow();
  const { busy, failed } = useFreshness();

  if (!QUOTA_PROVIDERS.some(({ id }) => byId[id])) return null;

  return (
    <Group
      testID="settings-usage-group"
      footer={
        QUOTA_PROVIDERS.some(({ id }) => byId[id] && failed.has(id))
          ? 'Couldn’t get new numbers. These are the last ones.'
          : 'Plan limits reported by each provider.'
      }
    >
      {visibleQuotaProviders(byId).map(({ id, label }, i) => (
        <View key={id}>
          {i > 0 ? <Divider /> : null}
          <ProviderSection id={id} label={label} quota={byId[id]} now={now} refreshing={busy.has(id)} />
        </View>
      ))}
    </Group>
  );
}
