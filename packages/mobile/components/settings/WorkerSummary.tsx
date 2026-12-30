import { QUOTA_PROVIDERS } from '@qlan-ro/mainframe-client-core/side-band/quota';
import { useNow } from '../../hooks/useNow';
import { usePushSettings } from '../../hooks/usePushSettings';
import { openScreen } from '../../lib/open-screen';
import { updatesSummary, usageSummary } from '../../lib/worker-summary';
import { useCliUpdateStore } from '../../store/cli-update';
import { useQuotaStore } from '../../store/quota';
import { Group, GroupRow } from '../ui/group';
import { useFreshProviderInfo } from '../../hooks/useFreshProviderInfo';

export const WORKER_SECTIONS = { push: 'Push to phone', usage: 'Usage', updates: 'Updates' };
export type WorkerSectionId = keyof typeof WORKER_SECTIONS;

function usePushSummary() {
  const { values, loadFailed } = usePushSettings(true);
  if (!values) return loadFailed ? 'Couldn’t load' : 'Loading…';
  const choices = Object.values(values);
  return `${choices.filter((on) => on === true).length} of ${choices.length} on`;
}

/** What the connected worker sends, has used and can update: a line each, opening its own page. */
export function WorkerSummary({ id }: { id: string }) {
  useFreshProviderInfo();
  const push = usePushSummary();
  const now = useNow();
  const quotas = useQuotaStore((s) => s.byId);
  const updates = Object.values(useCliUpdateStore((s) => s.byId));
  const rows: [WorkerSectionId, string][] = [['push', push]];
  if (QUOTA_PROVIDERS.some((provider) => quotas[provider.id])) rows.push(['usage', usageSummary(quotas, now)]);
  if (updates.length > 0) rows.push(['updates', updatesSummary(updates)]);
  return (
    <Group>
      {rows.map(([section, value], i) => (
        <GroupRow
          key={section}
          testID={`settings-worker-${section}`}
          label={WORKER_SECTIONS[section]}
          value={value}
          chevron
          last={i === rows.length - 1}
          onPress={() => openScreen({ pathname: '/(tabs)/settings/worker/[id]/[section]', params: { id, section } })}
        />
      ))}
    </Group>
  );
}
