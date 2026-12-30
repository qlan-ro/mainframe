import { Fragment, useMemo } from 'react';
import { Group, Divider } from '../ui/group';
import { ProviderCliRow } from './ProviderCliRow';
import { useNow } from '../../hooks/useNow';
import { updatesNote } from '../../lib/cli-update-format';
import { cliKey, useFreshness } from '../../lib/fresh-provider-info';
import { useCliUpdateStore } from '../../store/cli-update';

/** Renders nothing until the daemon reports an updatable CLI, so older daemons see no change. */
export function ProviderCliGroup() {
  const byId = useCliUpdateStore((s) => s.byId);
  const statuses = useMemo(() => Object.values(byId).sort((a, b) => a.adapterId.localeCompare(b.adapterId)), [byId]);
  const { busy, failed } = useFreshness();
  const now = useNow();
  if (statuses.length === 0) return null;

  return (
    <Group
      testID="settings-provider-cli-group"
      footer={updatesNote(
        statuses.map((status) => ({
          ...status,
          checkFailed: status.checkFailed || failed.has(cliKey(status.adapterId)),
        })),
        statuses.some(({ adapterId }) => busy.has(cliKey(adapterId))),
        now,
      )}
    >
      {statuses.map((status, i) => (
        <Fragment key={status.adapterId}>
          <ProviderCliRow status={status} />
          {i < statuses.length - 1 ? <Divider /> : null}
        </Fragment>
      ))}
    </Group>
  );
}
