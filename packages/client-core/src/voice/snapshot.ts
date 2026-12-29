import type { VoiceErrorCode, VoiceMode } from '@qlan-ro/mainframe-types';
import type { VoiceEnd, VoiceNotice } from './conversation';
import type { DriverPhase } from './driver';
import type { VoiceAudience } from './ports';

export type VoicePhase =
  | 'off'
  | 'no-key'
  | 'no-permission'
  | 'connecting'
  | 'listening'
  | 'working'
  | 'speaking'
  | 'muted'
  | 'needs-you'
  | 'lost-connection'
  /** The Live time limit was reached: `resume` continues in a new session. */
  | 'paused'
  /** Exact, waiting for a tap. */
  | 'ready';

export interface VoiceSnapshot {
  readonly phase: VoicePhase;
  readonly mode: VoiceMode | null;
  readonly targetId: string | null;
  readonly microphoneOn: boolean;
  readonly agentRunning: boolean;
  /** Who reads what is said to a shared bot. Known before anything is sent. */
  readonly audience: VoiceAudience | null;
  /** Messages that got no answer. `retryUnconfirmed` sends them again without a duplicate. */
  readonly unconfirmed: readonly string[];
  readonly canRetryRecording: boolean;
  /** The latest answer can be said again. `unheard`: some of it came while the voice was kept quiet. */
  readonly answer: 'said' | 'unheard' | null;
  readonly notice: VoiceNotice | VoiceErrorCode | 'unreachable' | null;
  readonly ended: VoiceEnd | null;
}

export const OFF: VoiceSnapshot = {
  phase: 'off',
  mode: null,
  targetId: null,
  microphoneOn: false,
  agentRunning: false,
  audience: null,
  unconfirmed: [],
  canRetryRecording: false,
  answer: null,
  notice: null,
  ended: null,
};

const PHASES: Record<DriverPhase, VoicePhase> = {
  connecting: 'connecting',
  lost: 'lost-connection',
  paused: 'paused',
  speaking: 'speaking',
  muted: 'muted',
  busy: 'working',
  listening: 'listening',
  ready: 'ready',
};

interface PhaseFacts {
  readonly mode: VoiceMode;
  readonly blocked: 'no-key' | 'no-permission' | null;
  /** The daemon or the chat could not be asked before the session began. */
  readonly failed: boolean;
  readonly ready: boolean;
  readonly driver: DriverPhase;
  readonly running: boolean;
  readonly waiting: boolean;
}

export function phaseOf({ mode, blocked, failed, ready, driver, running, waiting }: PhaseFacts): VoicePhase {
  if (blocked) return blocked;
  if (failed) return 'lost-connection';
  if (!ready) return 'connecting';
  if (driver === 'connecting' || driver === 'lost' || driver === 'paused') return PHASES[driver];
  if (waiting) return 'needs-you';
  // A person who is recording, muted or listening to a reply sees that; otherwise the agent's work shows.
  const idle = driver === 'ready' || (driver === 'listening' && mode === 'live');
  return idle && running ? 'working' : PHASES[driver];
}
