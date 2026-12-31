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

/** The place of what happened at `at` with no question behind it: after the turn it came in or followed. */
export function placeAt(at: number, loaded: LoadedTranscript): ExchangePlace {
  const { messages, away } = loaded;
  const before = lastBefore(messages, at);
  // The rest of the conversation may hold a later message that comes first.
  if (away && before === messages[messages.length - 1]) return 'hidden';
  return placeOf(before?.id, loaded);
}

export function lastBefore(messages: readonly TranscriptMessage[], at: number): TranscriptMessage | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const sent = messages[i]!.createdAt?.getTime();
    if (sent !== undefined && sent <= at) return messages[i];
  }
  return undefined;
}
