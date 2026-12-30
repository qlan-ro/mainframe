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
