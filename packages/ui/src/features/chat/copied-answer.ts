/** What was last copied out of a session, so that a paste in another one can say where it is from. */
import type { DraftQuote } from './composer/draft-content/draft-content-store';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { sourceAt } from './thread/quote-source';

interface Copied {
  text: string;
  worker: string;
  /** The session, which for a side chat is the one it belongs to. */
  chatId: string;
  title: string | undefined;
  /** None for a side chat's message, which its session doesn't hold. */
  messageId?: string;
  at?: Date;
  markdown?: boolean;
}

let last: Copied | undefined;

/** The clipboard may break lines differently from the selection. */
const words = (text: string) => text.replace(/\s+/g, ' ').trim();

export function rememberCopy(copied: Omit<Copied, 'worker'>): void {
  last = { ...copied, worker: getActiveDaemon().id };
}

/** The quote a pasted text becomes. Undefined when it was not copied in another session, or is one word: a path, a name. */
export function pastedAnswer(text: string, chatId: string | undefined): Omit<DraftQuote, 'id'> | undefined {
  if (!last || !words(text).includes(' ') || words(text) !== words(last.text)) return undefined;
  const here = last.worker === getActiveDaemon().id;
  if (here && last.chatId === chatId) return undefined;
  const title = last.title?.trim() || 'another session';
  const { messageId, at, markdown } = last;
  return {
    kind: 'quote',
    quote: text.trim(),
    note: '',
    markdown,
    source: sourceAt(last.title?.trim() ? `From “${title}”` : `From ${title}`, at),
    from: { title, at: at?.getTime(), ...(here && { place: { chatId: last.chatId, messageId } }) },
  };
}
