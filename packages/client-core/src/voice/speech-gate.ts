const LOUD = 0.008;
/** Shorter gaps than this are pauses between words. */
const PAUSE_MS = 600;
/** Between sentences a real voice paused for up to 1.2 s, so an interrupted one is over only after this. */
const OVER_MS = 1_500;

/** Turns the level of the voice into "is it talking", and holds an interruption until that utterance is over. */
export class SpeechGate {
  private lastLoudAt = -Infinity;
  private skipping = false;

  /** Silences the utterance under way. */
  skip(now: number): void {
    this.skipping = now - this.lastLoudAt < OVER_MS;
  }

  next(level: number, now: number): { readonly speaking: boolean; readonly silenced: boolean } {
    if (level > LOUD) this.lastLoudAt = now;
    const quietMs = now - this.lastLoudAt;
    if (quietMs >= OVER_MS) this.skipping = false;
    return { speaking: quietMs < PAUSE_MS && !this.skipping, silenced: this.skipping };
  }
}
