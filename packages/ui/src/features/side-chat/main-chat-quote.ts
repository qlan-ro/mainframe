/** The main chat as a side chat's first message carries it: a quote whose first line says what it is. */
const HEADING = /The main chat so far(?: \(latest part\))?/;
const CLOCK = /\d[\d:.]*(?:\s?[AaPp]\.?[Mm]\.?)?/;
const FIRST_LINE = new RegExp(`^(?:>\\s?)?(${HEADING.source})(?:, up to (${CLOCK.source}))?`, 'm');

export const mainChatHeading = (cut: boolean, until?: string) =>
  `The main chat so far${cut ? ' (latest part)' : ''}${until ? `, up to ${until}` : ''}`;

export interface MainChatQuote {
  title: string;
  until?: string;
}

/** Whether a quote, or a message with one in it, holds the main chat. */
export function findMainChat(text: string): MainChatQuote | undefined {
  const found = FIRST_LINE.exec(text);
  return found ? { title: found[1]!, until: found[2] } : undefined;
}
