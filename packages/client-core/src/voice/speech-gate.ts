const LOUD = 0.008;
/** Shorter gaps than this are pauses between words. */
const PAUSE_MS = 600;

/** Turns the level of the voice into "is it talking", and holds an interruption until that utterance is over. */
export class SpeechGate {
  private lastLoudAt = -Infinity;
  private skipping = false;

  /** Silences the utterance under way. */
  skip(now: number): void {
    this.skipping = now - this.lastLoudAt < PAUSE_MS;
  }

  next(level: number, now: number): { readonly speaking: boolean; readonly silenced: boolean } {
    if (level > LOUD) this.lastLoudAt = now;
    const talking = now - this.lastLoudAt < PAUSE_MS;
    if (!talking) this.skipping = false;
    return { speaking: talking && !this.skipping, silenced: this.skipping };
  }
}
