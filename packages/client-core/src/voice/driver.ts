import type { Conversation } from './conversation';
import type { Hush, VoicePause } from './hush';
import type { UsageMeter } from './limits';
import type { VoiceEngineDeps } from './ports';
import type { VoiceEnd, VoiceNotice } from './conversation';

export const NEEDS_YOU = 'The agent needs you on screen before it can go on.';
export const NOT_SENT = 'That was not sent. It is back in the message box.';

/** What a mode is doing, apart from what the agent is doing. */
export type DriverPhase = 'connecting' | 'lost' | 'paused' | 'speaking' | 'muted' | 'busy' | 'listening' | 'ready';

/** What Live and Exact share with the engine. */
export interface VoiceDriver {
  readonly phase: DriverPhase;
  readonly microphoneOn: boolean;
  /** On while the device or the person keeps the voice quiet. */
  readonly hush: Pick<Hush, 'on'>;
  start(): Promise<void>;
  paragraphs(texts: readonly string[], sentKey: string): void;
  /** Says an answer from its start, even one that came in silence. The microphone stays as it is. */
  repeat(texts: readonly string[]): void;
  attention(waiting: boolean): void;
  /** The chat refused a message. Its words are a draft again. */
  notSent(sentKey: string): void;
  activity(running: boolean): void;
  /** Stops the sound. The agent keeps working. */
  interrupt(): void;
  /** Stops the sound for a reason of the device's own. What is said once it has passed is read again. */
  pause(reason: VoicePause): void;
  /** Lifts one pause, or all of them. */
  unpause(reason?: VoicePause): void;
  /** The person asked for something new, so its reply is read even after an interruption. */
  resumeReading(): void;
  /** Releases the microphone and the connection. `keepAll` drafts every unsent word, not just pending requests. */
  close(keepAll: boolean): Promise<void>;
}

export interface DriverHost {
  readonly deps: VoiceEngineDeps;
  readonly conversation: Conversation;
  readonly usage: UsageMeter;
  keepDraft(text: string): void;
  notice(notice: VoiceNotice): void;
  /** Reports a failed start or transcription: a missing key, a refused microphone, or a daemon code. */
  failed(error: unknown): void;
  changed(): void;
  end(reason: VoiceEnd): void;
}
