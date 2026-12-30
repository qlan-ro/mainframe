import { Mic, MicOff, Smartphone, Speaker, VolumeX, X, type LucideIcon } from 'lucide-react-native';
import { Pressable } from 'react-native';
import { useUniwind } from 'uniwind';
import type { VoicePhase, VoiceSnapshot } from '@qlan-ro/mainframe-client-core/voice/voice-engine';
import { audioRoute } from '../../lib/voice/voice-platform';
import { setVoiceMuted, talk, useVoiceUi, voiceEngine } from '../../lib/voice/voice-session';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { Btn } from '../ui/btn';

const LIVE_ON = new Set<VoicePhase>(['listening', 'working', 'speaking', 'muted']);
const CAN_TALK = new Set<VoicePhase>(['ready', 'speaking', 'working']);

type IconProps = { icon: LucideIcon; label: string; testID: string; onPress: () => void };

function IconButton({ icon: Icon, label, testID, onPress }: IconProps) {
  const { theme } = useUniwind();
  const t = theme === 'dark' ? MV_DARK : MV_LIGHT;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      className="h-11 w-11 items-center justify-center"
    >
      <Icon size={20} color={t.text2} />
    </Pressable>
  );
}

export function MuteButton({ snapshot, testID }: { snapshot: VoiceSnapshot; testID: string }) {
  if (snapshot.mode !== 'live' || !LIVE_ON.has(snapshot.phase)) return null;
  const muted = !snapshot.microphoneOn;
  return (
    <IconButton
      testID={testID}
      icon={muted ? MicOff : Mic}
      label={muted ? 'Unmute' : 'Mute'}
      onPress={() => void setVoiceMuted(!muted)}
    />
  );
}

/** Live only: the phone's own voice follows whatever is connected. */
function SpeakerButton({ snapshot }: { snapshot: VoiceSnapshot }) {
  const route = useVoiceUi((s) => s.route);
  if (snapshot.mode !== 'live' || !LIVE_ON.has(snapshot.phase) || !route) return null;
  const onSpeaker = route.output === 'speaker';
  const other = route.headset ? 'headset' : 'phone';
  return (
    <IconButton
      testID="voice-speaker"
      icon={onSpeaker ? Speaker : Smartphone}
      label={onSpeaker ? `Play on the ${other}` : 'Play on the speaker'}
      onPress={() => void audioRoute.setSpeaker(!onSpeaker)}
    />
  );
}

/** One tap to talk, one to send. */
function TalkButton({ phase }: { phase: VoicePhase }) {
  if (phase === 'listening') {
    return (
      <>
        <IconButton
          testID="voice-discard"
          icon={X}
          label="Discard the recording"
          onPress={() => void voiceEngine.cancelRecording()}
        />
        <Btn small kind="primary" testID="voice-talk" onPress={() => void voiceEngine.finishRecording()}>
          Send
        </Btn>
      </>
    );
  }
  if (!CAN_TALK.has(phase)) return null;
  return (
    <Btn small kind="primary" testID="voice-talk" onPress={() => void talk()}>
      Talk
    </Btn>
  );
}

export function VoiceControls({ snapshot }: { snapshot: VoiceSnapshot }) {
  const { mode, phase } = snapshot;
  return (
    <>
      {phase === 'speaking' && (
        <IconButton
          testID="voice-interrupt"
          icon={VolumeX}
          label="Stop talking. The agent keeps working."
          onPress={() => voiceEngine.interrupt()}
        />
      )}
      <SpeakerButton snapshot={snapshot} />
      <MuteButton snapshot={snapshot} testID="voice-mute" />
      {mode === 'exact' && <TalkButton phase={phase} />}
      <Btn small testID="voice-end" onPress={() => void voiceEngine.end()}>
        {phase === 'connecting' ? 'Cancel' : 'End'}
      </Btn>
    </>
  );
}
