export interface CaptionPiece {
  readonly who: 'you' | 'voice';
  readonly text: string;
  /** When it was said, on the session's timeline. */
  readonly startMs?: number;
  readonly endMs?: number;
}

const WHO: Record<string, CaptionPiece['who']> = {
  'session.input_transcript.delta': 'you',
  'session.output_transcript.delta': 'voice',
};

/** More than any caption shows, and little enough to rebuild on every word. */
const MAX_CAPTION = 400;

/** A longer silence than this divides two utterances, and the second comes without a space of its own. */
const APART_MS = 1_000;

/** What a Live message adds to the captions, read from the raw data-channel message. */
export function captionPiece(data: unknown): CaptionPiece | undefined {
  if (typeof data !== 'object' || data === null) return undefined;
  const { type, delta, start_ms, end_ms } = data as Record<string, unknown>;
  const who = typeof type === 'string' ? WHO[type] : undefined;
  if (!who || typeof delta !== 'string' || !delta) return undefined;
  const at = typeof start_ms === 'number' && typeof end_ms === 'number' ? { startMs: start_ms, endMs: end_ms } : {};
  return { who, text: delta, ...at };
}

/** The caption after `piece`: it grows while one side talks and starts over when the other does. */
export function addCaption(caption: CaptionPiece | null, piece: CaptionPiece): CaptionPiece {
  if (caption?.who !== piece.who) return { ...piece, text: piece.text.slice(-MAX_CAPTION) };
  const apart = (piece.startMs ?? 0) - (caption.endMs ?? Infinity) > APART_MS;
  const space = apart && /\S$/.test(caption.text) && /^\S/.test(piece.text) ? ' ' : '';
  return { ...piece, text: `${caption.text}${space}${piece.text}`.slice(-MAX_CAPTION) };
}
