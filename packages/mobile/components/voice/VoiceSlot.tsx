import { useVoiceIsHere, type VoiceSubject } from '../../lib/voice/voice-session';
import { VoicePanel } from './VoicePanel';

/** In a message box: the panel while voice is on in that conversation. */
export function VoiceSlot({ subject }: { subject: VoiceSubject }) {
  return useVoiceIsHere(subject.id) ? <VoicePanel subject={subject} /> : null;
}
