import type { Speech } from '@qlan-ro/mainframe-client-core/voice/ports';
import { useVoicePrefs } from '../voice-prefs';

/** Without an installed voice the browser reports nothing at all, neither a start nor an error. */
const START_WAIT_MS = 5_000;

function utteranceOf(text: string): SpeechSynthesisUtterance {
  const { voice, rate } = useVoicePrefs.getState();
  const utterance = new SpeechSynthesisUtterance(text);
  const chosen = voice ? speechSynthesis.getVoices().find(({ voiceURI }) => voiceURI === voice) : undefined;
  // Without a voice of its own, or when the chosen one was removed, the system picks one for its language.
  if (chosen) utterance.voice = chosen;
  utterance.lang = chosen?.lang ?? navigator.language;
  utterance.rate = rate;
  return utterance;
}

/** The computer's own voice, as the person set it up. */
export class SystemSpeech implements Speech {
  /** Also keeps the utterance alive: a browser may collect one that only it refers to, and never end it. */
  private current: { readonly utterance: SpeechSynthesisUtterance; readonly done: () => void } | null = null;

  read(text: string): Promise<void> {
    this.stop();
    return new Promise((resolve, reject) => {
      if (typeof speechSynthesis === 'undefined') return reject(new Error('This computer has no system voice.'));
      const utterance = utteranceOf(text);
      const settle = (finish: () => void) => {
        clearTimeout(timer);
        if (this.current?.utterance === utterance) this.current = null;
        finish();
      };
      const timer = setTimeout(() => {
        settle(() => reject(new Error('The system voice did not start.')));
        speechSynthesis.cancel();
      }, START_WAIT_MS);
      utterance.onstart = () => clearTimeout(timer);
      utterance.onend = () => settle(resolve);
      utterance.onerror = ({ error }) =>
        settle(error === 'interrupted' || error === 'canceled' ? resolve : () => reject(new Error(error)));
      this.current = { utterance, done: () => settle(resolve) };
      speechSynthesis.speak(utterance);
    });
  }

  stop(): void {
    const { current } = this;
    if (!current) return;
    speechSynthesis.cancel();
    current.done();
  }
}
