import { Fragment, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { useUniwind } from 'uniwind';
import { AddServerSheet } from '../components/daemon/AddServerSheet';
import { RepairSheet } from '../components/daemon/RepairSheet';
import { STATUS_COPY, statusTone } from '../components/daemon/status';
import { Btn } from '../components/ui/btn';
import { ConnDot, ServerChip, type ConnStatus } from '../components/ui/chips';
import { Divider, Group, GroupRow } from '../components/ui/group';
import { NavBar } from '../components/ui/nav-bar';
import { Text } from '../components/ui/text';
import { useWorkerProjects, type Worker, type WorkerState } from '../hooks/useWorkers';
import { connectWorker, disconnectWorker } from '../lib/switch-server';
import type { Server } from '../store/servers';
import { MV_DARK, MV_LIGHT } from '../theme/tokens';

const STATUS: Record<WorkerState, ConnStatus> = {
  loading: 'connecting',
  connected: 'connected',
  offline: 'unreachable',
  'needs-repair': 'needs-repair',
  disconnected: 'disconnected',
};

function WorkerRow({ worker: { server, state }, onRepair }: { worker: Worker; onRepair: (server: Server) => void }) {
  const t = useUniwind().theme === 'dark' ? MV_DARK : MV_LIGHT;
  const status = STATUS[state];
  const { id, label } = server;
  const [action, press] =
    state === 'disconnected'
      ? ['Connect', () => connectWorker(id)]
      : state === 'needs-repair'
        ? ['Pair again', () => onRepair(server)]
        : ['Disconnect', () => disconnectWorker(id)];
  return (
    <View testID={`worker-${id}`} className="min-h-11 flex-row items-center gap-3 px-4 py-3">
      <ServerChip d={server} size={38} dim={state === 'offline' || state === 'disconnected'} />
      <View className="min-w-0 flex-1">
        <Text numberOfLines={2} className="text-mv-16 font-semibold text-mv-text">
          {label}
        </Text>
        <View className="mt-0.5 flex-row items-center gap-1.5">
          <ConnDot status={status} size={7} />
          <Text className="text-mv-13" style={{ color: statusTone(t, status) }}>
            {STATUS_COPY[status]}
          </Text>
        </View>
      </View>
      <Btn
        small
        kind={state === 'disconnected' || state === 'needs-repair' ? 'tinted' : 'secondary'}
        accessibilityLabel={`${action} ${label}`}
        testID={`worker-${id}-action`}
        onPress={press}
      >
        {action}
      </Btn>
    </View>
  );
}

export default function WorkersScreen() {
  const { workers } = useWorkerProjects();
  const [adding, setAdding] = useState(false);
  const [repairing, setRepairing] = useState<Server | null>(null);
  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar back title="Workers" testID="workers-nav" onBackPress={() => router.back()} />
      <ScrollView contentContainerStyle={{ paddingTop: 16, paddingBottom: 44 }}>
        <Group
          testID="workers"
          footer={
            workers.length
              ? 'Disconnect stops this phone from using a worker. It stays paired and its work keeps running.'
              : undefined
          }
        >
          {workers.map((worker) => (
            <Fragment key={worker.origin}>
              <WorkerRow worker={worker} onRepair={setRepairing} />
              <Divider />
            </Fragment>
          ))}
          <GroupRow label="Pair a worker" chevron last testID="workers-add" onPress={() => setAdding(true)} />
        </Group>
      </ScrollView>
      <AddServerSheet visible={adding} onClose={() => setAdding(false)} />
      <RepairSheet visible={repairing !== null} server={repairing} onClose={() => setRepairing(null)} />
    </View>
  );
}
