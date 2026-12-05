import { Fragment, useMemo } from 'react';
import { Group, Divider } from '../ui/group';
import { ProviderCliRow } from './ProviderCliRow';
import { useCliUpdateStore } from '../../store/cli-update';

/** Settings → Provider CLIs. Renders nothing until the daemon reports an updatable CLI, so older daemons see no change. */
export function ProviderCliGroup() {
  const byId = useCliUpdateStore((s) => s.byId);
  const statuses = useMemo(() => Object.values(byId).sort((a, b) => a.adapterId.localeCompare(b.adapterId)), [byId]);
  if (statuses.length === 0) return null;

  return (
    <Group
      testID="settings-provider-cli-group"
      header="Provider CLIs"
      footer="Updates run on the server, not on this phone. Running sessions keep their version until they restart."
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
