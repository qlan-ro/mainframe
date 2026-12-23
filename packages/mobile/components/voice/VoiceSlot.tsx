import { useVoiceIsHere, type VoiceSubject } from '../../lib/voice/voice-session';
import { VoiceElsewhere } from './VoiceBar';
import { VoicePanel } from './VoicePanel';

/** In a message box: the panel while voice is on in that conversation, a row while it is on in another. */
export function VoiceSlot({ subject }: { subject: VoiceSubject }) {
  return useVoiceIsHere(subject.id) ? <VoicePanel subject={subject} /> : <VoiceElsewhere />;
}
