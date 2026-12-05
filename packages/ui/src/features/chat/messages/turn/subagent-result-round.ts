import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';

export function roundEnd(
  messages: readonly TranscriptMessage[],
  round: 'initial' | 'resume',
  prompt: string | undefined,
  userText: (message: TranscriptMessage) => string,
  startsLate: boolean | undefined,
  endsEarly: boolean,
): number {
  if (startsLate) return 0;
  const expected = prompt?.replace(/\s+/g, ' ').trim();
  const starts = messages.flatMap((message, index) => (message.role === 'user' ? [index] : []));
  if (!starts.length) return 0;
  let roundIndex = 0;
  if (round === 'resume') {
    if (!expected || endsEarly) return 0;
    const matches = starts.slice(1).filter((index) => userText(messages[index]!) === expected);
    if (matches.length !== 1) return 0;
    roundIndex = starts.indexOf(matches[0]!);
  } else if (expected && userText(messages[starts[0]!]!) !== expected) {
    return 0;
  }
  return starts[roundIndex + 1] ?? (endsEarly ? 0 : messages.length);
}
