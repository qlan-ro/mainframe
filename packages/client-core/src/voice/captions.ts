export interface CaptionPiece {
  readonly who: 'you' | 'voice';
  readonly text: string;
}

const WHO: Record<string, CaptionPiece['who']> = {
  'session.input_transcript.delta': 'you',
  'session.output_transcript.delta': 'voice',
};

/** More than any caption shows, and little enough to rebuild on every word. */
const MAX_CAPTION = 400;

/** What a Live message adds to the captions, read from the raw data-channel message. */
export function captionPiece(data: unknown): CaptionPiece | undefined {
  if (typeof data !== 'object' || data === null) return undefined;
  const { type, delta } = data as { type?: unknown; delta?: unknown };
  const who = typeof type === 'string' ? WHO[type] : undefined;
  return who && typeof delta === 'string' && delta ? { who, text: delta } : undefined;
}

/** The caption after `piece`: it grows while one side talks and starts over when the other does. */
export function addCaption(caption: CaptionPiece | null, piece: CaptionPiece): CaptionPiece {
  const text = caption?.who === piece.who ? caption.text + piece.text : piece.text;
  return { who: piece.who, text: text.slice(-MAX_CAPTION) };
}
