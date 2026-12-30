import { activate, useWorkerStatus, WorkerAction, workerFix } from './WorkerPage';
import { PhonePermission } from './PushGroup';
import { useRef, useState, type ComponentRef } from 'react';
import { View, Pressable, ScrollView } from 'react-native';
import { Text } from '../ui/text';
import Constants from 'expo-constants';
import { ChevronRight } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import { NavBar } from '../ui/nav-bar';
import { Group, GroupRow, Divider } from '../ui/group';
import { SegmentedControl } from '../ui/segmented';
import { ServerChip, ConnDot } from '../ui/chips';
import { STATUS_COPY, statusTone } from '../daemon/status';
import { AddServerSheet } from '../daemon/AddServerSheet';
import { useTabPage } from '../../store/tab-scroll';
import { useSettingsStore } from '../../store/settings';
import { MV_DARK, MV_LIGHT, MV_TAB_BAR_CLEARANCE } from '../../theme/tokens';
import { useWorkerProjects, type Worker } from '../../hooks/useWorkers';
import { cloudOrigin, useCloudAccount } from '../../lib/cloud/account';
import { useCloudSignIn } from '../../lib/cloud/sign-in';
import { openScreen } from '../../lib/open-screen';
import { useFreshProviderInfo } from '../../hooks/useFreshProviderInfo';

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

function WorkerRow({ worker, onOpen, retry }: { worker: Worker; onOpen: () => void; retry: () => void }) {
  const { server } = worker;
  const { id, label } = server;
  const { active, status } = useWorkerStatus(worker);
  const t = useUniwind().theme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <>
      <View className="flex-row items-center gap-2 px-3.5">
        <Pressable
          testID={`settings-worker-${id}`}
          accessibilityRole="button"
          onPress={() => {
            if (!active && status === 'connected') activate(id);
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
          {!workerFix(status) && <ChevronRight size={14} color={t.text4} />}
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
    <View className="min-h-11 flex-row items-center justify-between gap-3 px-4 py-2">
      <Text className="text-mv-16 text-mv-text">Appearance</Text>
      <View className="max-w-[230px] flex-1">
        <SegmentedControl
          testID="settings-appearance-segmented"
          options={APPEARANCE_OPTIONS.map(([label]) => label)}
          value={appearanceLabel(appearance)}
          onChange={handleAppearanceChange}
        />
      </View>
    </View>
  );
}

export function SettingsScreen() {
  useFreshProviderInfo();
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  const { compact, ...scroll } = useTabPage('settings', () => list.current?.scrollTo({ y: 0 }));
  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar large compact={compact} title="Settings" testID="settings-nav-bar" />
      <ScrollView
        ref={list}
        {...scroll}
        contentContainerStyle={{ paddingTop: 16, paddingBottom: MV_TAB_BAR_CLEARANCE }}
      >
        <ServersGroup open={(id) => openScreen({ pathname: '/(tabs)/settings/worker/[id]', params: { id } })} />
        <CloudGroup />
        <Group header="This phone">
          <PhonePermission />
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
