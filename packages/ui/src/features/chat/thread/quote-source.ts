/** Where a quote is from, as its block in the composer says it (C14). */
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';

function when(date: Date, now: Date): string {
  const clock = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (date.toDateString() === now.toDateString()) return ` at ${clock}`;
  const sameYear = date.getFullYear() === now.getFullYear();
  const day = date.toLocaleDateString([], {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
  return `, ${day} at ${clock}`;
}

type QuotedMessage = Pick<TranscriptMessage, 'role'> & { createdAt?: Date };

export function quoteSource({ role, createdAt }: QuotedMessage, now: Date = new Date()): string {
  return sourceAt(role === 'user' ? 'From your message' : 'From the reply', createdAt, now);
}

/** "From the side chat at 11:42 AM". */
export const sourceAt = (from: string, at: Date | undefined, now: Date = new Date()): string =>
  at ? `${from}${when(at, now)}` : from;

/** For text picked in a launch or a terminal, which carries no time of its own. */
export function outputSource(name: string, now: Date = new Date()): string {
  return `From the output of ${name}${when(now, now)}`;
}

/** The message a selection starts in. */
export function selectedMessageId(selection: Selection | null): string | undefined {
  const node = selection?.anchorNode;
  const element = node instanceof Element ? node : node?.parentElement;
  return element?.closest<HTMLElement>('[data-message-id]')?.dataset.messageId;
}
