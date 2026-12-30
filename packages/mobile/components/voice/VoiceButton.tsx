import { AudioLines } from 'lucide-react-native';
import { Pressable } from 'react-native';
import { useUniwind } from 'uniwind';
import { askForVoice, useVoiceIsHere, type VoiceSubject } from '../../lib/voice/voice-session';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';

/** Beside Send. The panel replaces it while voice is on in this chat. */
export function VoiceButton({ subject }: { subject: VoiceSubject }) {
  const { theme } = useUniwind();
  const t = theme === 'dark' ? MV_DARK : MV_LIGHT;
  if (useVoiceIsHere(subject.id)) return null;
  return (
    <Pressable
      testID="composer-voice"
      accessibilityRole="button"
      accessibilityLabel={`Talk to ${subject.speaker ?? subject.name}`}
      onPress={() => void askForVoice(subject)}
      className="h-11 w-11 shrink-0 items-center justify-center"
    >
      <AudioLines size={20} color={t.text2} />
    </Pressable>
  );
}
