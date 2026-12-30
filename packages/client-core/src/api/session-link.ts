/** A link to a session, or to one message in it. It opens where that session is. */
export type SessionPlace = { chatId: string; messageId?: string };

export function sessionLink({ chatId, messageId }: SessionPlace): string {
  const session = `mainframe://sessions/${encodeURIComponent(chatId)}`;
  return messageId ? `${session}?message=${encodeURIComponent(messageId)}` : session;
}

export function parseSessionLink(href: string): SessionPlace | undefined {
  const match = /^mainframe:\/\/sessions\/([\w.~%-]{1,512})(?:\?message=([\w.~%-]{1,512}))?$/.exec(href);
  if (!match) return undefined;
  try {
    const [chatId, messageId] = match.slice(1).map((part) => part && decodeURIComponent(part));
    return chatId ? { chatId, ...(messageId && { messageId }) } : undefined;
  } catch {
    return undefined;
  }
}

/** `From [Its title](mainframe://…)`, which both an agent and a person can read. */
export function fromSession(title: string, place: SessionPlace | undefined): string {
  const name = title
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\\`*_[\]<>&~|]/g, '\\$&');
  return `From ${place ? `[${name}](${sessionLink(place)})` : name}`;
}

const SOURCE_LINE = /(?:^|\n\n)From \[((?:\\.|[^\\\]\n])+)\]\((mainframe:\/\/sessions\/[^\s)]+)\)\s*$/;

/** A text that ends in such a line, taken apart. */
export function splitSessionSource(text: string): { text: string; source?: SessionPlace & { title: string } } {
  const match = SOURCE_LINE.exec(text);
  const place = match && parseSessionLink(match[2]!);
  if (!match || !place) return { text };
  return { text: text.slice(0, match.index), source: { ...place, title: match[1]!.replace(/\\(.)/g, '$1') } };
}
