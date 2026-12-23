import { useEffect } from 'react';
import { ScrollView } from 'react-native';
import { OFF, type VoiceSnapshot } from '@qlan-ro/mainframe-client-core/voice/snapshot';
import { VoiceCard } from '../../components/voice/VoicePanel';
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
const on: VoiceSnapshot = { ...OFF, mode: 'live', phase: 'listening', targetId: subject.id, microphoneOn: true };
const STATES: [VoiceSnapshot, PhoneFacts?][] = [
  [on],
  [{ ...on, phase: 'speaking' }],
  [
    { ...on, phase: 'muted', microphoneOn: false },
    { ...online, held: 'call' },
  ],
  [{ ...on, phase: 'needs-you', microphoneOn: false }],
  [{ ...on, phase: 'lost-connection', notice: 'voice_quota_exceeded' }],
  [{ ...on, phase: 'no-permission' }],
  [{ ...on, mode: 'exact', phase: 'listening' }],
  [{ ...on, mode: 'exact', phase: 'ready', audience: { revision: 1, readers: 'Olivia and James' } }],
  [on, { ...online, workerOnline: false }],
];

export default function GalleryVoice() {
  useForceColorScheme('light');
  useEffect(() => {
    useVoiceUi.setState({
      caption: { who: 'voice', text: 'The build passed. Two release notes still need a title.' },
      route: { output: 'speaker', headset: true },
    });
    return () => useVoiceUi.setState({ caption: null, route: null });
  }, []);
  return (
    <ScrollView className="flex-1 bg-mv-content" contentContainerStyle={{ paddingTop: 56, paddingBottom: 40 }}>
      {STATES.map(([snapshot, facts = online], index) => (
        <VoiceCard key={index} subject={subject} snapshot={snapshot} view={voiceView(snapshot, facts)} />
      ))}
    </ScrollView>
  );
}
