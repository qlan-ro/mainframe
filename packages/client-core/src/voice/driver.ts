import type { Conversation } from './conversation';
import type { UsageMeter } from './limits';
import type { VoiceEngineDeps } from './ports';
import type { VoiceEnd, VoiceNotice } from './conversation';

export const NEEDS_YOU = 'The agent needs you on screen before it can go on.';

/** What a mode is doing, apart from what the agent is doing. */
export type DriverPhase = 'connecting' | 'lost' | 'paused' | 'speaking' | 'muted' | 'busy' | 'listening' | 'ready';

/** What Live and Exact share with the engine. */
export interface VoiceDriver {
  readonly phase: DriverPhase;
  readonly microphoneOn: boolean;
  start(): Promise<void>;
  paragraphs(texts: readonly string[], sentKey: string): void;
  attention(waiting: boolean): void;
  activity(running: boolean): void;
  /** Stops the sound. The agent keeps working. */
  interrupt(): void;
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
