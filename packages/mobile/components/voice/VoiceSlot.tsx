import { useVoiceIsHere, type VoiceSubject } from '../../lib/voice/voice-session';
import { VoiceElsewhere } from './VoiceBar';
import { VoicePanel } from './VoicePanel';

/** The panel while voice is on in that conversation, a row while it is on in another. */
export function VoiceSlot({ subject, framed }: { subject: VoiceSubject; framed?: boolean }) {
  return useVoiceIsHere(subject.id) ? <VoicePanel {...{ subject, framed }} /> : <VoiceElsewhere framed={framed} />;
}
