import { useEffect } from 'react';
import { ScrollView, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { FolderOpen, MessageSquare, Settings } from 'lucide-react-native';
import { OFF, type VoiceSnapshot } from '@qlan-ro/mainframe-client-core/voice/snapshot';
import { SessionsHome } from '../../components/sessions/SessionsHome';
import { TabBar } from '../../components/ui/tab-bar';
import { VoiceBarCard } from '../../components/voice/VoiceBar';
import { useVoiceBarBottom } from '../../components/voice/VoiceHost';
import { VoiceCard } from '../../components/voice/VoicePanel';
import { MV_SESSIONS_VM } from '../../gallery/fixtures';
import { useForceColorScheme } from '../../gallery/use-force-color-scheme';
import { useVoiceUi, type VoiceSubject } from '../../lib/voice/voice-session';
import { voiceView, type PhoneFacts } from '../../lib/voice/voice-view';

const subject: VoiceSubject = {
  id: 'voice-gallery',
  name: 'Release notes',
  workerId: null,
  workerName: 'Studio',
  shared: false,
  target: () => Promise.reject(new Error('Gallery')),
  keepDraft() {},
  open() {},
};
const online: PhoneFacts = { held: null, workerOnline: true, workerName: 'Studio' };
const offline = { ...online, workerOnline: false };
const live: VoiceSnapshot = { ...OFF, mode: 'live', phase: 'listening', targetId: subject.id, microphoneOn: true };
const exact: VoiceSnapshot = { ...live, mode: 'exact', phase: 'ready', microphoneOn: false };
const readers = 'Everyone with access to Garden shed: Olivia Bennett, James Porter and Amelia Clarke';
const shared = { ...exact, audience: { revision: 1, readers } };

type State = [VoiceSnapshot, PhoneFacts?];
const PANELS: Record<string, State[]> = {
  live: [
    [live],
    [{ ...live, phase: 'speaking' }],
    [
      { ...live, phase: 'muted', microphoneOn: false },
      { ...online, held: 'call' },
    ],
    [
      { ...live, phase: 'muted', microphoneOn: false, answer: 'unheard' },
      { ...online, held: 'call' },
    ],
    [{ ...live, phase: 'needs-you', microphoneOn: false }],
    [{ ...live, phase: 'lost-connection', notice: 'voice_quota_exceeded' }],
    [{ ...live, phase: 'no-permission' }],
  ],
  exact: [
    [exact],
    [{ ...exact, answer: 'said' }],
    [{ ...exact, phase: 'listening', microphoneOn: true }],
    [{ ...exact, phase: 'working' }],
    [{ ...exact, phase: 'speaking' }],
    [{ ...exact, notice: 'nothing-heard' }],
    [{ ...exact, notice: 'voice_provider_timeout', canRetryRecording: true }],
  ],
  shared: [
    [shared],
    [{ ...shared, phase: 'listening', microphoneOn: true }],
    [{ ...shared, unconfirmed: ['Water the figs tomorrow morning and tell Olivia'] }],
  ],
  offline: [
    [live, offline],
    [exact, offline],
    [{ ...live, phase: 'needs-you', microphoneOn: false }, offline],
  ],
};

function Bar() {
  const bottom = useVoiceBarBottom(true);
  const tab = { focused: false, onPress() {} };
  return (
    <View className="flex-1 bg-mv-window-bg">
      <SessionsHome
        activeSessions={MV_SESSIONS_VM.slice(0, 2)}
        recentSessions={MV_SESSIONS_VM.slice(2)}
        projectFilters={['All']}
        activeFilter="All"
        onFilterChange={() => {}}
        search=""
        onSearchChange={() => {}}
        refreshing={false}
        onRefresh={() => {}}
        onSessionPress={() => {}}
        onArchive={(_id, close) => close()}
        onOpenSandbox={() => {}}
        onNewSession={() => {}}
        canCreate
      />
      <TabBar
        items={[
          { ...tab, key: 'sessions', icon: MessageSquare, label: 'Sessions', focused: true },
          { ...tab, key: 'projects', icon: FolderOpen, label: 'Projects' },
          { ...tab, key: 'settings', icon: Settings, label: 'Settings' },
        ]}
      />
      <VoiceBarCard {...{ bottom, subject, snapshot: live, view: voiceView(live, online) }} />
    </View>
  );
}

/** `?show=` picks the states: `live`, `exact`, `shared`, `offline`, `bar` above the tabs, or the first-use `setup`. */
export default function GalleryVoice() {
  const { show = 'live' } = useLocalSearchParams<{ show?: string }>();
  useForceColorScheme('light');
  useEffect(() => {
    useVoiceUi.setState({
      caption: { who: 'voice', text: 'The build passed. Two release notes still need a title.' },
      route: { output: 'speaker', headset: true },
      setup: show === 'setup' ? subject : null,
    });
    return () => useVoiceUi.setState({ caption: null, route: null, setup: null });
  }, [show]);
  if (show === 'bar') return <Bar />;
  return (
    <ScrollView className="flex-1 bg-mv-content" contentContainerStyle={{ paddingTop: 56, paddingBottom: 40 }}>
      {(PANELS[show] ?? []).map(([snapshot, facts = online], index) => (
        <VoiceCard key={index} subject={subject} snapshot={snapshot} view={voiceView(snapshot, facts)} />
      ))}
    </ScrollView>
  );
}
