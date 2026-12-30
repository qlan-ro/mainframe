import VoiceAudio, { type VoiceAudioMode } from '../../../modules/voice-audio';

let claims = 0;

/** Takes the phone's audio. The returned release does nothing once something else has taken it since. */
export async function claimAudio(mode: VoiceAudioMode): Promise<() => void> {
  const claim = ++claims;
  await VoiceAudio.start(mode);
  return () => {
    if (claim !== claims) return;
    VoiceAudio.stop().catch((error: unknown) => console.warn('[voice] the audio session did not stop', error));
  };
}
