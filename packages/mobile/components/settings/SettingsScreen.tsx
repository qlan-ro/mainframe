import { RequestPreviews } from './RequestPreviews';
import { useState } from 'react';
import { View, Pressable, ScrollView } from 'react-native';
import { Text } from '../ui/text';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { ChevronRight } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { NavBar } from '../ui/nav-bar';
import { Group, GroupRow, Divider } from '../ui/group';
import { SegmentedControl } from '../ui/segmented';
import { ServerChip, ConnDot, type ConnStatus } from '../ui/chips';
import { STATUS_COPY, statusTone, useServerStatus } from '../daemon/status';
import { AddServerSheet } from '../daemon/AddServerSheet';
import { RenameSheet } from '../daemon/RenameSheet';
import { RepairSheet } from '../daemon/RepairSheet';
import { confirmRemoveServer } from '../daemon/RemoveConfirm';
import { PushGroup } from './PushGroup';
import { ProviderCliGroup } from './ProviderCliGroup';
import { UsageGroup } from './UsageGroup';
import { useSettingsStore } from '../../store/settings';
import { useServersStore, type Server } from '../../store/servers';
import { MV_DARK, MV_LIGHT, MV_TAB_BAR_CLEARANCE } from '../../theme/tokens';
import { useWorkerProjects, type Worker } from '../../hooks/useWorkers';
import { cloudOrigin, useCloudAccount } from '../../lib/cloud/account';
import { useCloudSignIn } from '../../lib/cloud/sign-in';
import { openScreen } from '../../lib/open-screen';
import { switchServer, disconnectWorker } from '../../lib/switch-server';
import { Btn } from '../ui/btn';

function CloudGroup() {
  const { account, ended } = useCloudAccount();
  const waiting = useCloudSignIn((s) => s.status === 'waiting');
  if (!cloudOrigin()) return null;
  const value = account?.profile.name ?? (waiting ? 'Signing in…' : ended ? 'Signed out' : 'Sign in');
  return (
    <Group>
      <GroupRow
        label="Mainframe Cloud"
        value={value}
        chevron
        last
        testID="settings-open-cloud"
        onPress={() => openScreen('/cloud')}
      />
    </Group>
  );
}

function activate(id: string) {
  void switchServer(id).catch(() => {
    const store = useServersStore.getState();
    if (store.activeId === id && store.status[id] === 'connecting') store.setStatus(id, 'unreachable');
  });
}

function WorkerAction({ server, status, retry }: { server: Server; status: ConnStatus; retry?: () => void }) {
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

function WorkerRow({ worker, onOpen, retry }: { worker: Worker; onOpen: () => void; retry: () => void }) {
  const { server, state } = worker;
  const { id, label } = server;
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
  const t = useUniwind().theme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <>
      <View className="flex-row items-center gap-2 px-3.5">
        <Pressable
          testID={`settings-worker-${id}`}
          accessibilityRole="button"
          onPress={() => {
            if (!active && status !== 'disconnected') activate(id);
            onOpen();
          }}
          className="min-w-0 flex-1 flex-row items-center gap-3 py-2.5"
        >
          <ServerChip d={server} size={34} />
          <View className="min-w-0 flex-1">
            <Text numberOfLines={1} className="text-mv-16 font-semibold text-mv-text">
              {label}
            </Text>
            <View className="flex-row items-center gap-1.5">
              <ConnDot status={status} size={7} />
              <Text className="text-mv-13" style={{ color: statusTone(t, status) }}>
                {STATUS_COPY[status]}
              </Text>
            </View>
          </View>
          <ChevronRight size={14} color={t.text4} />
        </Pressable>
        <WorkerAction server={server} status={status} retry={active ? undefined : retry} />
      </View>
      <Divider />
    </>
  );
}

function ServersGroup({ open }: { open: (id: string) => void }) {
  const { workers, refresh } = useWorkerProjects();
  const [adding, setAdding] = useState(false);
  return (
    <>
      <Group
        testID="settings-servers-group"
        header="Workers"
        footer="Open a worker to see its sessions in the Sessions tab."
      >
        {workers.map((worker) => (
          <WorkerRow key={worker.server.id} worker={worker} retry={refresh} onOpen={() => open(worker.server.id)} />
        ))}
        <GroupRow label="Add worker" last chevron onPress={() => setAdding(true)} />
      </Group>
      <AddServerSheet visible={adding} onClose={() => setAdding(false)} />
    </>
  );
}

type Appearance = 'system' | 'dark' | 'light';

const APPEARANCE_OPTIONS: readonly [string, Appearance][] = [
  ['System', 'system'],
  ['Light', 'light'],
  ['Dark', 'dark'],
];

function appearanceLabel(appearance: Appearance): string {
  return APPEARANCE_OPTIONS.find(([, value]) => value === appearance)?.[0] ?? 'System';
}

function TranscriptGroup() {
  const showRunningSteps = useSettingsStore((s) => s.showRunningSteps);
  const setShowRunningSteps = useSettingsStore((s) => s.setShowRunningSteps);
  const showMentionedFiles = useSettingsStore((s) => s.showMentionedFiles);
  const setShowMentionedFiles = useSettingsStore((s) => s.setShowMentionedFiles);
  return (
    <>
      <GroupRow
        testID="settings-show-running-steps"
        label="Show steps while a turn runs"
        toggle
        toggleValue={showRunningSteps}
        onToggleChange={setShowRunningSteps}
      />
      <GroupRow
        testID="settings-show-mentioned-files"
        label="Show files in the chat (preview)"
        toggle
        toggleValue={showMentionedFiles}
        onToggleChange={setShowMentionedFiles}
      />
    </>
  );
}

function AppearanceGroup() {
  const { appearance, setAppearance } = useSettingsStore();
  const handleAppearanceChange = (label: string) => {
    const option = APPEARANCE_OPTIONS.find(([optionLabel]) => optionLabel === label);
    if (option) setAppearance(option[1]);
  };
  return (
    <View className="p-3">
      <Text className="mb-2 text-mv-15 text-mv-text">Appearance</Text>
      <SegmentedControl
        testID="settings-appearance-segmented"
        options={APPEARANCE_OPTIONS.map(([label]) => label)}
        value={appearanceLabel(appearance)}
        onChange={handleAppearanceChange}
      />
    </View>
  );
}

function WorkerPage({ server, back }: { server: Server; back: () => void }) {
  const router = useRouter();
  const [sheet, show] = useState<'name' | 'address'>();
  const { id, label, host } = server;
  const active = useServersStore((s) => s.activeId === id);
  const status = useServerStatus()(id);
  const enabled = status !== 'disconnected';
  const remove = () =>
    confirmRemoveServer(server, (anyLeft) => {
      if (!anyLeft) router.replace('/welcome');
    });
  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar back="Settings" onBackPress={back} title={label} sub={STATUS_COPY[status]} testID="settings-worker-nav" />
      <ScrollView contentContainerStyle={{ paddingTop: 16, paddingBottom: MV_TAB_BAR_CLEARANCE }}>
        <Group>
          <GroupRow label="Name" value={label} chevron onPress={() => show('name')} />
          <GroupRow label="Address" mono value={host} chevron onPress={() => show('address')} />
          <GroupRow
            label="Use on this phone"
            toggle
            toggleValue={enabled}
            onToggleChange={(on) => (on ? activate(id) : disconnectWorker(id))}
            last
          />
        </Group>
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

export function SettingsScreen() {
  const [selected, open] = useState<string>();
  const server = useServersStore((s) => s.servers.find((item) => item.id === selected));
  if (server) return <WorkerPage key={server.id} server={server} back={() => open(undefined)} />;
  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar large title="Settings" testID="settings-nav-bar" />
      <ScrollView contentContainerStyle={{ paddingTop: 16, paddingBottom: MV_TAB_BAR_CLEARANCE }}>
        <ServersGroup open={open} />
        <CloudGroup />
        <Group header="This phone">
          <AppearanceGroup />
          <Divider />
          <TranscriptGroup />
          <GroupRow
            testID="settings-app-version"
            label="App version"
            value={Constants.expoConfig?.version ?? '—'}
            last
          />
        </Group>
      </ScrollView>
    </View>
  );
}
