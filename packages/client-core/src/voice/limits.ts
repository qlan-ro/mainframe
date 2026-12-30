/** Prices and time limits of a voice session. Prices are OpenAI's list prices in US dollars. */
export const LIVE_USD_PER_MINUTE = 0.05;
export const LIVE_MIN_BILLED_MS = 15_000;
export const TRANSCRIBE_USD_PER_MINUTE = 0.0045;

export const LIVE_LIMIT_MS = 30 * 60_000;
export const QUIET_IDLE_MS = 2 * 60_000;
export const QUIET_WORKING_MS = 10 * 60_000;
export const RECORDING_LIMIT_MS = 10 * 60_000;
/** Two quick taps. No word is shorter, and OpenAI refuses a tenth of a second of audio. */
export const RECORDING_MIN_MS = 300;

/** How long a request waits for words still being transcribed, and how often it waits again when it has none. */
export const LATE_WORDS_MS = 800;
export const LATE_WORDS_ROUNDS = 3;
/** How long an ended Live session may take to confirm before its connection is closed anyway. */
export const CLOSE_WAIT_MS = 1_000;
export const PROGRESS_EVERY_MS = 15_000;

/** The most the voice model takes in one append. */
export const VOICE_APPEND_MAX_TOKENS = 500;

export interface VoiceUsage {
  readonly elapsedMs: number;
  readonly estimatedCostUsd: number;
}

const minutes = (ms: number) => ms / 60_000;

/** Voice time and its estimated cost across the Live sessions and recordings of one voice session. */
export class UsageMeter {
  private liveSince: number | null = null;
  private recordingSince: number | null = null;
  private elapsedMs = 0;
  private costUsd = 0;

  liveStarted(now: number): void {
    this.liveEnded(now);
    this.liveSince = now;
  }

  liveEnded(now: number): void {
    const usage = this.read(now);
    this.elapsedMs = usage.elapsedMs;
    this.costUsd = usage.estimatedCostUsd;
    this.liveSince = null;
  }

  recordingStarted(now: number): void {
    this.recordingSince = now;
  }

  recordingEnded(now: number): void {
    this.elapsedMs = this.read(now).elapsedMs;
    this.recordingSince = null;
  }

  transcribed(durationMs: number): void {
    this.costUsd += minutes(durationMs) * TRANSCRIBE_USD_PER_MINUTE;
  }

  read(now: number): VoiceUsage {
    if (this.liveSince === null) {
      const recording = this.recordingSince === null ? 0 : now - this.recordingSince;
      return { elapsedMs: this.elapsedMs + recording, estimatedCostUsd: this.costUsd };
    }
    const live = now - this.liveSince;
    const billed = minutes(Math.max(live, LIVE_MIN_BILLED_MS)) * LIVE_USD_PER_MINUTE;
    return { elapsedMs: this.elapsedMs + live, estimatedCostUsd: this.costUsd + billed };
  }
}
