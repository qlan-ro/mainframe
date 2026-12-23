import type { Speech } from '@qlan-ro/mainframe-client-core/voice/ports';

/** Without an installed voice the browser reports nothing at all, neither a start nor an error. */
const START_WAIT_MS = 5_000;

/** The computer's own voice, in the language of the system. */
export class SystemSpeech implements Speech {
  /** Also keeps the utterance alive: a browser may collect one that only it refers to, and never end it. */
  private current: { readonly utterance: SpeechSynthesisUtterance; readonly done: () => void } | null = null;

  read(text: string): Promise<void> {
    this.stop();
    return new Promise((resolve, reject) => {
      if (typeof speechSynthesis === 'undefined') return reject(new Error('This computer has no system voice.'));
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = navigator.language;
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
