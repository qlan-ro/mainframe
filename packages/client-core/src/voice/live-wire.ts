/**
 * Every OpenAI Live event shape the clients use, in one place.
 *
 * They follow OpenAI's Live reference and real sessions of December 2026: every event read here carries an
 * `event_id`, and an append takes at most 500 tokens and a nullable `delegation_id`.
 */
export interface TranscriptFragment {
  readonly id?: string;
  readonly text: string;
  readonly startMs: number;
}

export type LiveServerEvent =
  | { readonly type: 'heard'; readonly fragment: TranscriptFragment }
  | { readonly type: 'said' }
  | { readonly type: 'delegation'; readonly id: string; readonly offsetMs: number }
  | { readonly type: 'error' }
  /** `content`: the provider's safety filter ended it. */
  | { readonly type: 'closed'; readonly reason: 'content' | 'other' };

/** Comes just before a session closes with something still unsaid. The close itself is the news. */
const CUT_SHORT = 'context_injection_incomplete';

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : undefined;

function delegation(event: Record<string, unknown>): LiveServerEvent | undefined {
  const details = record(event.delegation);
  if (typeof details?.id !== 'string' || !details.id || typeof event.offset_ms !== 'number') return undefined;
  if (details.target !== undefined && details.target !== 'client') return undefined;
  return { type: 'delegation', id: details.id, offsetMs: event.offset_ms };
}

function heard(event: Record<string, unknown>): LiveServerEvent | undefined {
  if (typeof event.delta !== 'string' || typeof event.start_ms !== 'number') return undefined;
  const id = typeof event.event_id === 'string' ? { id: event.event_id } : {};
  return { type: 'heard', fragment: { ...id, text: event.delta, startMs: event.start_ms } };
}

/** Events the engine has no use for, and malformed ones, read as `undefined`. */
export function parseLiveEvent(data: unknown): LiveServerEvent | undefined {
  const event = record(data);
  switch (event?.type) {
    case 'session.input_transcript.delta':
      return heard(event);
    case 'session.output_transcript.delta':
      return { type: 'said' };
    case 'session.delegation.created':
      return delegation(event);
    case 'session.closed':
      return { type: 'closed', reason: event.reason === 'content' ? 'content' : 'other' };
    case 'error':
      return record(event.error)?.code === CUT_SHORT ? undefined : { type: 'error' };
    default:
      return undefined;
  }
}

/** A result the voice says. `delegationId` is null for what answers no request. */
export const sayEvent = (content: string, delegationId: string | null) => ({
  type: 'session.commentary.append',
  content,
  delegation_id: delegationId,
});

/** Context the voice knows but does not say. */
export const contextEvent = (content: string, delegationId: string | null) => ({
  type: 'session.thinking.append',
  content,
  delegation_id: delegationId,
});

export const muteEvent = (muted: boolean) => ({
  type: muted ? 'session.input_audio.mute' : 'session.input_audio.unmute',
});

export const closeEvent = () => ({ type: 'session.close' });
