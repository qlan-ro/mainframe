import * as ExpoSpeech from 'expo-speech';
import type { Speech } from '@qlan-ro/mainframe-client-core/voice/ports';
import { claimAudio } from './audio-session';

/** Android says nothing at all when no voice is installed. */
const START_WAIT_MS = 5_000;
/** Between paragraphs the sound stays ours; after the last one, music may play on. */
const RELEASE_MS = 1_500;

/** The phone's own voice, in the phone's language. */
export class SystemSpeech implements Speech {
  private current: { readonly done: () => void } | null = null;
  /** Counts the stops, so that one made while the audio session opens still counts. */
  private stops = 0;
  private releasing: ReturnType<typeof setTimeout> | undefined;

  async read(text: string): Promise<void> {
    this.stop();
    clearTimeout(this.releasing);
    const { stops } = this;
    const releaseAudio = await claimAudio('playback');
    try {
      if (stops === this.stops) await this.speak(text);
    } finally {
      clearTimeout(this.releasing);
      this.releasing = setTimeout(releaseAudio, RELEASE_MS);
    }
  }

  stop(): void {
    this.stops++;
    const { current } = this;
    if (!current) return;
    void ExpoSpeech.stop();
    current.done();
  }

  private speak(text: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const settle = (finish: () => void) => {
        clearTimeout(timer);
        if (this.current === reading) this.current = null;
        finish();
      };
      const reading = { done: () => settle(resolve) };
      this.current = reading;
      const timer = setTimeout(() => settle(() => reject(new Error('The system voice did not start.'))), START_WAIT_MS);
      ExpoSpeech.speak(text, {
        onStart: () => clearTimeout(timer),
        onDone: () => settle(resolve),
        onStopped: () => settle(resolve),
        onError: (error) => settle(() => reject(error)),
      });
    });
  }
}
