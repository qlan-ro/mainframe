import { RequestPreviews } from './RequestPreviews';
import { useState } from 'react';
import { View, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { NavBar } from '../ui/nav-bar';
import { Group, GroupRow } from '../ui/group';
import { type ConnStatus } from '../ui/chips';
import { STATUS_COPY, useServerStatus } from '../daemon/status';
import { RenameSheet } from '../daemon/RenameSheet';
import { RepairSheet } from '../daemon/RepairSheet';
import { confirmRemoveServer } from '../daemon/RemoveConfirm';
import { PushGroup } from './PushGroup';
import { ProviderCliGroup } from './ProviderCliGroup';
import { UsageGroup } from './UsageGroup';
import { useServersStore, type Server } from '../../store/servers';
import { MV_TAB_BAR_CLEARANCE } from '../../theme/tokens';
import { type Worker } from '../../hooks/useWorkers';
import { switchServer, disconnectWorker } from '../../lib/switch-server';
import { Btn } from '../ui/btn';

export function activate(id: string) {
  void switchServer(id).catch(() => {
    const store = useServersStore.getState();
    if (store.activeId === id && store.status[id] === 'connecting') store.setStatus(id, 'unreachable');
  });
}

export function WorkerAction({ server, status, retry }: { server: Server; status: ConnStatus; retry?: () => void }) {
  const { id, label } = server;
  const [repair, setRepair] = useState(false);
  const action =
    status === 'unreachable'
      ? 'Retry'
      : status === 'needs-repair'
        ? 'Pair again'
        : status === 'disconnected'
          ? 'Connect'
          : null;
  function fix() {
    if (status === 'needs-repair') setRepair(true);
    else if (status === 'unreachable' && retry) retry();
    else activate(id);
  }
  return (
    <>
      {action && (
        <Btn small kind="tinted" accessibilityLabel={`${action} ${label}`} onPress={fix}>
          {action}
        </Btn>
      )}
      {repair && <RepairSheet visible server={server} onClose={() => setRepair(false)} />}
    </>
  );
}

export function useWorkerStatus({ server: { id }, state }: Worker) {
  const active = useServersStore((s) => s.activeId === id);
  const live = useServerStatus()(id);
  const status: ConnStatus =
    active || (state === 'loading' && live !== 'connected')
      ? live
      : state === 'loading'
        ? 'connecting'
        : state === 'offline'
          ? 'unreachable'
          : state;
  return { active, status };
}

function ConnectionAction({ server, status, retry }: { server: Server; status: ConnStatus; retry?: () => void }) {
  if (status === 'connecting' || (status === 'connected' && !retry)) return null;
  return (
    <View className="mb-5 items-center">
      {status === 'connected' ? (
        <Btn onPress={() => activate(server.id)}>Connect</Btn>
      ) : (
        <WorkerAction server={server} status={status} retry={retry} />
      )}
    </View>
  );
}

export function WorkerPage({ worker, retry }: { worker: Worker; retry: () => void }) {
  const { server } = worker;
  const { active, status } = useWorkerStatus(worker);
  const router = useRouter();
  const [sheet, show] = useState<'name' | 'address'>();
  const { id, label, host } = server;
  const enabled = status !== 'disconnected';
  const remove = () =>
    confirmRemoveServer(server, (anyLeft) => {
      if (!anyLeft) router.replace('/welcome');
    });
  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar
        back="Settings"
        onBackPress={() => router.back()}
        title={label}
        sub={STATUS_COPY[status]}
        testID="settings-worker-nav"
      />
      <ScrollView contentContainerStyle={{ paddingTop: 16, paddingBottom: MV_TAB_BAR_CLEARANCE }}>
        <Group>
          <GroupRow label="Name" value={label} chevron onPress={() => show('name')} />
          <GroupRow label="Address" last={!enabled} mono value={host} chevron onPress={() => show('address')} />
          {enabled && <GroupRow label="Disconnect" onPress={() => disconnectWorker(id)} last />}
        </Group>
        <ConnectionAction server={server} status={status} retry={active ? undefined : retry} />
        {active && <PushGroup />}
        {active && status === 'connected' && (
          <>
            <RequestPreviews key={id} />
            <UsageGroup />
            <ProviderCliGroup />
          </>
        )}
        <Group>
          <GroupRow testID="settings-disconnect-row" label={`Remove ${label}`} danger last onPress={remove} />
        </Group>
      </ScrollView>
      <RenameSheet visible={sheet === 'name'} server={server} onClose={() => show(undefined)} />
      <RepairSheet visible={sheet === 'address'} server={server} onClose={() => show(undefined)} />
    </View>
  );
}
