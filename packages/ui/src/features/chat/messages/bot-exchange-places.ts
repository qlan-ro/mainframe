import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';

/** Where a bot's question and answer go: an end of the transcript, `@` and the message they follow, or nowhere yet. */
export type ExchangePlace = 'head' | 'tail' | 'hidden' | `@${string}`;

export interface LoadedTranscript {
  messages: readonly TranscriptMessage[];
  /** Whether the message ends its turn on screen. */
  endsTurn: (messageId: string) => boolean;
  /** Messages exist before these that aren't loaded. */
  older: boolean;
  /** These are a window around a jump target, so their end is not the conversation's. */
  away: boolean;
}

/** An exchange follows the turn it was asked in: `anchor` is the last message there was when the question went out. */
export function placeOf(
  anchor: string | undefined,
  { messages, endsTurn, older, away }: LoadedTranscript,
): ExchangePlace {
  const end = away ? 'hidden' : 'tail';
  if (!anchor) return older || away ? 'hidden' : 'head';
  const from = messages.findIndex(({ id }) => id === anchor);
  if (from < 0) return older ? 'hidden' : end;
  const last = messages.slice(from).find(({ id }) => endsTurn(id));
  return last ? `@${last.id}` : end;
}
