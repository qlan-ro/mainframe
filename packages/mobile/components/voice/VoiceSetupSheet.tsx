import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { useUniwind } from 'uniwind';
import type { VoiceMode } from '@qlan-ro/mainframe-types';
import { preferredMode, useVoicePrefs } from '../../lib/voice/voice-prefs';
import { startVoice, useVoiceUi, type VoiceSubject } from '../../lib/voice/voice-session';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { Btn } from '../ui/btn';
import { Sheet, SheetTitle } from '../ui/sheet';
import { Text } from '../ui/text';

const MODES: readonly { readonly mode: VoiceMode; readonly name: string; readonly text: string }[] = [
  {
    mode: 'live',
    name: 'Live',
    text: 'A voice talks with you and sums up what the agent says. It listens the whole time. About $0.05 a minute.',
  },
  {
    mode: 'exact',
    name: 'Exact',
    text: 'You tap to talk, and this phone reads the answer word for word. Under $0.01 a minute.',
  },
];

function Choices({ subject }: { subject: VoiceSubject }) {
  const { theme } = useUniwind();
  const t = theme === 'dark' ? MV_DARK : MV_LIGHT;
  const [mode, setMode] = useState(() => preferredMode(subject.shared));
  const start = () => {
    useVoicePrefs.setState({ agreed: true });
    void startVoice(subject, mode);
  };
  return (
    <View className="gap-3 px-5">
      <Text className="text-mv-15 text-mv-text-2">
        Voice runs on your own OpenAI account, and OpenAI bills you. The key stays on your worker.
      </Text>
      <View accessibilityRole="radiogroup" className="rounded-xl bg-mv-content">
        {MODES.map(({ mode: value, name, text }) => (
          <Pressable
            key={value}
            testID={`voice-setup-${value}`}
            accessibilityRole="radio"
            accessibilityState={{ checked: mode === value }}
            onPress={() => setMode(value)}
            className="flex-row items-center gap-3 px-4 py-3"
          >
            <View className="min-w-0 flex-1">
              <Text className="text-mv-16 font-semibold text-mv-text">{name}</Text>
              <Text className="text-mv-14 text-mv-text-2">{text}</Text>
            </View>
            <View className="w-5">{mode === value && <Check size={18} color={t.accent} />}</View>
          </Pressable>
        ))}
      </View>
      <Text testID="voice-setup-consent" className="text-mv-13 text-mv-text-3">
        OpenAI receives what you say and, in Live, the agent’s answers. It never receives your files, tool output or
        earlier messages.
      </Text>
      <Btn kind="primary" testID="voice-setup-start" onPress={start}>
        Start talking
      </Btn>
    </View>
  );
}

/** Before the first voice session. The microphone is asked for only after Start. */
export function VoiceSetupSheet() {
  const subject = useVoiceUi((s) => s.setup);
  const close = () => useVoiceUi.setState({ setup: null });
  return (
    <Sheet visible={subject !== null} onClose={close} testID="voice-setup" scroll>
      {subject && (
        <>
          <SheetTitle title={`Talk to ${subject.speaker ?? subject.name}`} onClose={close} testID="voice-setup" />
          <Choices key={subject.id} subject={subject} />
        </>
      )}
    </Sheet>
  );
}
