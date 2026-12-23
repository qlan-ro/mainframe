import { Pressable, View } from 'react-native';
import { useVoiceSnapshot, useVoiceUi, voiceEngine, type VoiceSubject } from '../../lib/voice/voice-session';
import { Btn } from '../ui/btn';
import { Text } from '../ui/text';
import { MuteButton } from './VoiceControls';
import { UnconfirmedWords, useVoiceView } from './VoicePanel';
import { VoiceStateIcon } from './VoiceStateIcon';

function Session({ subject }: { subject: VoiceSubject }) {
  const snapshot = useVoiceSnapshot();
  const view = useVoiceView(snapshot, subject.workerName);
  return (
    <View className="flex-row items-center gap-1">
      <Pressable
        testID="voice-bar-open"
        accessibilityRole="button"
        accessibilityLabel={`${view.label}. Open ${subject.name}`}
        onPress={subject.open}
        className="min-h-11 min-w-0 flex-1 flex-row items-center gap-2"
      >
        <VoiceStateIcon phase={snapshot.phase} tone={view.tone} />
        <Text numberOfLines={1} className="min-w-0 shrink text-mv-15 font-semibold text-mv-text">
          {subject.name}
        </Text>
        <Text numberOfLines={1} className="shrink-0 text-mv-14 text-mv-text-2">
          {view.label}
        </Text>
      </Pressable>
      <MuteButton snapshot={snapshot} testID="voice-bar-mute" />
      <Btn small testID="voice-bar-end" onPress={() => void voiceEngine.end()}>
        End
      </Btn>
    </View>
  );
}

/** Voice while its chat is off screen: a row at the bottom, above the tabs. */
export function VoiceBar({ bottom }: { bottom: number }) {
  const { phase, unconfirmed } = useVoiceSnapshot();
  const subject = useVoiceUi((s) => s.subject);
  const panelShown = useVoiceUi((s) => s.panels > 0);
  const on = phase !== 'off';
  if (panelShown || !subject || (!on && unconfirmed.length === 0)) return null;
  return (
    <View
      testID="voice-bar"
      style={{ position: 'absolute', left: 12, right: 12, bottom }}
      className="rounded-2xl border-hairline border-mv-border bg-mv-content px-3 py-1"
    >
      {on ? <Session subject={subject} /> : <UnconfirmedWords unconfirmed={unconfirmed} />}
    </View>
  );
}
