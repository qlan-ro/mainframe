import { SpeechGate } from '@qlan-ro/mainframe-client-core/voice/speech-gate';

const SAMPLE_MS = 100;

function level(analyser: AnalyserNode, samples: Float32Array<ArrayBuffer>): number {
  analyser.getFloatTimeDomainData(samples);
  return Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
}

/** Plays the voice and reports when it is audible. */
export class RemoteAudio {
  private readonly element = new Audio();
  private readonly gate = new SpeechGate();
  private context: AudioContext | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private speaking = false;

  constructor(private readonly onSpeaking: (active: boolean) => void) {
    this.element.autoplay = true;
  }

  attach(stream: MediaStream): void {
    this.stop();
    this.element.srcObject = stream;
    this.element.play().catch((error: unknown) => console.warn('[voice] playback did not start', error));
    this.context = new AudioContext();
    void this.context.resume();
    const analyser = this.context.createAnalyser();
    this.context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    this.timer = setInterval(() => this.sample(level(analyser, samples)), SAMPLE_MS);
  }

  /** Silences what is being said now. What comes after it plays again. */
  skip(): void {
    this.gate.skip(performance.now());
    this.sample(0);
  }

  close(): void {
    this.stop();
    this.element.srcObject = null;
  }

  private sample(heard: number): void {
    const { speaking, silenced } = this.gate.next(heard, performance.now());
    this.element.muted = silenced;
    if (speaking === this.speaking) return;
    this.speaking = speaking;
    this.onSpeaking(speaking);
  }

  private stop(): void {
    clearInterval(this.timer);
    void this.context?.close();
    this.context = null;
  }
}
