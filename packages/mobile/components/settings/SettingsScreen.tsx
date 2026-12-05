import { transcriptEmbedEnabled } from '../../lib/transcript-bridge';
import { useState } from 'react';
import { View, Pressable, ScrollView, Alert } from 'react-native';
import { Text } from '../ui/text';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import Constants from 'expo-constants';
import { ChevronRight } from 'lucide-react-native';
import { useColorScheme } from 'nativewind';
import { NavBar } from '../ui/nav-bar';
import { Group, GroupRow, Divider } from '../ui/group';
import { SegmentedControl } from '../ui/segmented';
import { ServerChip, ConnDot, type ConnStatus } from '../ui/chips';
import { STATUS_COPY, statusTone } from '../daemon/status';
import { DaemonSheet } from '../daemon/DaemonSheet';
import { AddServerSheet } from '../daemon/AddServerSheet';
import { RenameSheet } from '../daemon/RenameSheet';
import { RepairSheet } from '../daemon/RepairSheet';
import { confirmRemoveServer } from '../daemon/RemoveConfirm';
import { ProviderCliGroup } from './ProviderCliGroup';
import { UsageGroup } from './UsageGroup';
import { useSettingsStore, type TranscriptMode } from '../../store/settings';
import { useServersStore, type Server } from '../../store/servers';
import { clearAuth } from '../../lib/auth';
import { daemonClient } from '../../lib/daemon-client';
import { MV_DARK, MV_LIGHT, MV_TAB_BAR_CLEARANCE } from '../../theme/tokens';

function ServersGroup() {
  const { colorScheme } = useColorScheme();
  const t = colorScheme === 'dark' ? MV_DARK : MV_LIGHT;
  const servers = useServersStore((s) => s.servers);
  const activeId = useServersStore((s) => s.activeId);
  const status = useServersStore((s) => s.status);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [addServerOpen, setAddServerOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<Server | null>(null);
  const [repairTarget, setRepairTarget] = useState<Server | null>(null);

  const active = servers.find((s) => s.id === activeId) ?? null;
  const activeStatus: ConnStatus = active ? (status[active.id] ?? 'connecting') : 'unreachable';
  const findServer = (id: string) => servers.find((s) => s.id === id) ?? null;

  return (
    <>
      <Group
        testID="settings-servers-group"
        header="Servers"
        footer="Agents and code run on the server you pick — one connected at a time. This phone runs nothing locally."
      >
        {active ? (
          <Pressable
            testID="settings-servers-active-row"
            onPress={() => setSwitcherOpen(true)}
            className="flex-row items-center gap-3 px-3.5 py-2.5"
          >
            <ServerChip d={active} size={34} testID="settings-servers-active-chip" />
            <View className="min-w-0 flex-1">
              <Text numberOfLines={1} style={{ letterSpacing: -0.2 }} className="text-mv-16 font-semibold text-mv-text">
                {active.label}
              </Text>
              <View className="mt-0.5 flex-row items-center gap-1.5">
                <ConnDot status={activeStatus} size={7} testID="settings-servers-active-dot" />
                <Text style={{ color: statusTone(t, activeStatus) }} className="text-mv-13 font-semibold">
                  {STATUS_COPY[activeStatus]}
                </Text>
              </View>
            </View>
            <ChevronRight size={14} color={t.text4} />
          </Pressable>
        ) : (
          <GroupRow
            testID="settings-servers-active-row"
            label="No servers paired"
            onPress={() => setAddServerOpen(true)}
            chevron
          />
        )}
        <Divider inset={60} />
        <GroupRow
          testID="settings-servers-manage-row"
          label="Manage Servers"
          value={String(servers.length)}
          chevron
          onPress={() => setSwitcherOpen(true)}
          last
        />
      </Group>

      <DaemonSheet
        testID="settings-servers-sheet"
        visible={switcherOpen}
        onClose={() => setSwitcherOpen(false)}
        onAddServer={() => {
          setSwitcherOpen(false);
          setAddServerOpen(true);
        }}
        onRename={(id) => setRenameTarget(findServer(id))}
        onRepair={(id) => setRepairTarget(findServer(id))}
        onRemove={(id) => {
          const target = findServer(id);
          if (target) confirmRemoveServer(target);
        }}
      />
      <AddServerSheet visible={addServerOpen} onClose={() => setAddServerOpen(false)} />
      <RenameSheet visible={renameTarget !== null} server={renameTarget} onClose={() => setRenameTarget(null)} />
      <RepairSheet visible={repairTarget !== null} server={repairTarget} onClose={() => setRepairTarget(null)} />
    </>
  );
}

type Appearance = 'system' | 'dark' | 'light';

const NOTIFICATION_KEYS = [
  { key: 'permissions', label: 'Permissions' },
  { key: 'questions', label: 'Questions' },
  { key: 'plans', label: 'Plans' },
  { key: 'errors', label: 'Errors' },
  { key: 'taskComplete', label: 'Task Complete' },
  { key: 'sessionStarted', label: 'Session Started' },
] as const;

const APPEARANCE_OPTIONS: readonly [string, Appearance][] = [
  ['System', 'system'],
  ['Light', 'light'],
  ['Dark', 'dark'],
];

const TRANSCRIPT_OPTIONS: readonly [string, TranscriptMode][] = [
  ['Detailed', 'detailed'],
  ['Compact', 'compact'],
];

function transcriptLabel(mode: TranscriptMode): string {
  return TRANSCRIPT_OPTIONS.find(([, value]) => value === mode)?.[0] ?? 'Detailed';
}

function appearanceLabel(appearance: Appearance): string {
  return APPEARANCE_OPTIONS.find(([, value]) => value === appearance)?.[0] ?? 'System';
}

export function SettingsScreen() {
  const router = useRouter();
  const {
    notifications,
    liveActivity,
    appearance,
    transcript,
    sharedTranscript,
    setSharedTranscript,
    setNotification,
    setLiveActivity,
    setAppearance,
    setTranscript,
  } = useSettingsStore();
  const handleTranscriptChange = (label: string) => {
    const option = TRANSCRIPT_OPTIONS.find(([optionLabel]) => optionLabel === label);
    if (option) setTranscript(option[1]);
  };
  const handleAppearanceChange = (label: string) => {
    const option = APPEARANCE_OPTIONS.find(([optionLabel]) => optionLabel === label);
    if (option) setAppearance(option[1]);
  };

  const handleDisconnect = () => {
    Alert.alert('Disconnect', 'Are you sure you want to disconnect from the daemon?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Disconnect',
        style: 'destructive',
        onPress: async () => {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          daemonClient.disconnect();
          await clearAuth();
          router.replace('/welcome');
        },
      },
    ]);
  };

  return (
    <View className="flex-1 bg-mv-window-bg">
      <NavBar large title="Settings" testID="settings-nav-bar" />
      <ScrollView className="flex-1" contentContainerStyle={{ paddingTop: 16, paddingBottom: MV_TAB_BAR_CLEARANCE }}>
        <Group
          testID="settings-notifications-group"
          header="Notifications"
          footer="Delivered as push notifications while the agent runs in the background."
        >
          {NOTIFICATION_KEYS.map(({ key, label }, i) => (
            <GroupRow
              key={key}
              testID={`settings-notification-${key}`}
              label={label}
              toggle
              toggleValue={notifications[key]}
              onToggleChange={(value) => setNotification(key, value)}
              last={i === NOTIFICATION_KEYS.length - 1}
            />
          ))}
        </Group>

        <Group testID="settings-live-activity-group" header="Live Activity">
          <GroupRow
            testID="settings-live-activity-toggle"
            label="Show Live Activity"
            toggle
            toggleValue={liveActivity}
            onToggleChange={setLiveActivity}
            last
          />
        </Group>

        <Group testID="settings-appearance-group" header="Appearance">
          <View className="p-2">
            <SegmentedControl
              testID="settings-appearance-segmented"
              options={APPEARANCE_OPTIONS.map(([label]) => label)}
              value={appearanceLabel(appearance)}
              onChange={handleAppearanceChange}
            />
          </View>
        </Group>

        <Group
          testID="settings-transcript-group"
          header="Transcript"
          footer="Detailed shows every tool card. Compact shows each step as one line, groups routine activity, and folds finished work behind “Worked for…”."
        >
          <View className="p-2">
            <SegmentedControl
              testID="settings-transcript-segmented"
              options={TRANSCRIPT_OPTIONS.map(([label]) => label)}
              value={transcriptLabel(transcript)}
              onChange={handleTranscriptChange}
            />
          </View>
        </Group>

        {transcriptEmbedEnabled && (
          <Group header="Shared transcript" footer="Use the experimental shared transcript for existing chats.">
            <View className="p-2">
              <SegmentedControl
                options={['Off', 'On']}
                value={sharedTranscript ? 'On' : 'Off'}
                onChange={(value) => setSharedTranscript(value === 'On')}
              />
            </View>
          </Group>
        )}

        <ServersGroup />

        <ProviderCliGroup />

        <UsageGroup />

        <Group testID="settings-about-group" header="About">
          <GroupRow
            testID="settings-app-version"
            label="App Version"
            value={Constants.expoConfig?.version ?? '—'}
            last
          />
        </Group>

        <Group testID="settings-disconnect-group">
          <GroupRow testID="settings-disconnect-row" label="Disconnect" danger last onPress={handleDisconnect} />
        </Group>
      </ScrollView>
    </View>
  );
}
