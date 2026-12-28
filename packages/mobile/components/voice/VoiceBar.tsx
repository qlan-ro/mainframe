import { Pressable, View } from 'react-native';
import type { VoiceSnapshot } from '@qlan-ro/mainframe-client-core/voice/voice-engine';
import { useVoiceSnapshot, useVoiceUi, voiceEngine, type VoiceSubject } from '../../lib/voice/voice-session';
import type { VoiceView } from '../../lib/voice/voice-view';
import { Btn } from '../ui/btn';
import { Text } from '../ui/text';
import { MuteButton } from './VoiceControls';
import { UnconfirmedWords, useVoiceShown, useVoiceView, voiceFrame } from './VoicePanel';
import { VoiceStateIcon } from './VoiceStateIcon';

type SessionProps = { subject: VoiceSubject; snapshot: VoiceSnapshot; view: VoiceView };

function Session({ subject, snapshot, view }: SessionProps) {
  const { phase, unconfirmed } = snapshot;
  if (phase === 'off') return <UnconfirmedWords unconfirmed={unconfirmed} />;
  return (
    <View className="flex-row items-center gap-1">
      <Pressable
        testID="voice-bar-open"
        accessibilityRole="button"
        accessibilityLabel={`${view.brief}. Open ${subject.name}`}
        onPress={subject.open}
        className="min-h-11 min-w-0 flex-1 flex-row items-center gap-2"
      >
        <VoiceStateIcon phase={phase} tone={view.tone} />
        <Text numberOfLines={1} className="min-w-0 shrink text-mv-15 font-semibold text-mv-text">
          {subject.name}
        </Text>
        <Text numberOfLines={1} className="shrink-0 text-mv-14 text-mv-text-2">
          {view.brief}
        </Text>
      </Pressable>
      <MuteButton snapshot={snapshot} testID="voice-bar-mute" />
      <Btn small testID="voice-bar-end" onPress={() => void voiceEngine.end()}>
        End
      </Btn>
    </View>
  );
}

export function VoiceBarCard({ bottom, ...session }: SessionProps & { bottom: number }) {
  return (
    <View
      testID="voice-bar"
      style={{ position: 'absolute', left: 12, right: 12, bottom }}
      className="rounded-2xl border-hairline border-mv-border bg-mv-content px-3 py-1"
    >
      <Session {...session} />
    </View>
  );
}

function useSession(): SessionProps | null {
  const snapshot = useVoiceSnapshot();
  const subject = useVoiceUi((s) => s.subject);
  const view = useVoiceView(snapshot, subject?.workerName ?? '');
  if (!subject || (snapshot.phase === 'off' && snapshot.unconfirmed.length === 0)) return null;
  return { subject, snapshot, view };
}

/** Voice while its chat is off screen and no message box shows it: a row at the bottom. */
export function VoiceBar({ bottom }: { bottom: number }) {
  const session = useSession();
  const shown = useVoiceUi((s) => s.panels > 0);
  return session && !shown ? <VoiceBarCard bottom={bottom} {...session} /> : null;
}

function Row({ framed, ...session }: SessionProps & { framed?: boolean }) {
  useVoiceShown();
  return (
    <View testID="voice-elsewhere" className={`px-4 py-1 ${voiceFrame(framed)}`}>
      <Session {...session} />
    </View>
  );
}

/** The same row with another chat's message box, where a floating one would cover Send. */
export function VoiceElsewhere({ framed }: { framed?: boolean }) {
  const session = useSession();
  return session && <Row framed={framed} {...session} />;
}
