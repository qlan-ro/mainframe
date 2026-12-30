import type { MediaStreamTrack } from 'react-native-webrtc';
import { SpeechGate } from '@qlan-ro/mainframe-client-core/voice/speech-gate';

const SAMPLE_MS = 150;
/** Too quiet to hear, yet loud enough to measure when the skipped sentence is over. */
const HUSHED = 0.01;

interface Peer {
  getStats(): Promise<Map<string, { type?: string; kind?: string; audioLevel?: number }>>;
}

async function levelOf(peer: Peer): Promise<number> {
  let level = 0;
  for (const { type, kind, audioLevel } of (await peer.getStats()).values()) {
    if (type === 'inbound-rtp' && kind === 'audio') level = Math.max(level, audioLevel ?? 0);
  }
  return level;
}

/** Reports when the voice is audible, and skips a sentence. WebRTC itself plays the sound. */
export class RemoteVoice {
  private readonly gate = new SpeechGate();
  private track: MediaStreamTrack | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private speaking = false;
  private volume = 1;

  constructor(
    private readonly peer: Peer,
    private readonly onSpeaking: (active: boolean) => void,
  ) {}

  attach(track: MediaStreamTrack): void {
    this.close();
    this.track = track;
    this.timer = setInterval(() => {
      const { volume } = this;
      levelOf(this.peer).then(
        (level) => this.track === track && this.sample(level / volume),
        () => {},
      );
    }, SAMPLE_MS);
  }

  /** Silences what is being said now. What comes after it plays again. */
  skip(): void {
    this.gate.skip(Date.now());
    this.sample(0);
  }

  close(): void {
    clearInterval(this.timer);
    this.track = null;
  }

  private sample(level: number): void {
    const { speaking, silenced } = this.gate.next(level, Date.now());
    const volume = silenced ? HUSHED : 1;
    if (volume !== this.volume) {
      this.volume = volume;
      this.track?._setVolume(volume);
    }
    if (speaking === this.speaking) return;
    this.speaking = speaking;
    this.onSpeaking(speaking);
  }
}
