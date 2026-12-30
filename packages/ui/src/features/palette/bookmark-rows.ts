import type { SessionItem } from '../sessions/view-model/chat-to-thread-custom';
import { openSessionPlace } from '../sessions/open-session-place';
import type { SessionBookmark } from '../turn-bookmarks/use-all-bookmarks';
import { sessionProjectLabel, type SpotlightRow } from './use-spotlight-results';

const SHOWN = 8;

function dateOf(time: number): string {
  const date = new Date(time);
  const year = date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year });
}

interface Search {
  term: string;
  sessions: SessionItem[];
  projects: ReadonlyMap<string, string>;
}

/** The bookmarks with the word in them, or every one for the word "bookmarks". */
export function bookmarkRows(bookmarks: SessionBookmark[], { term, sessions, projects }: Search): SpotlightRow[] {
  const word = term.toLowerCase();
  const every = word === 'bookmarks' || word === 'bookmark';
  const byId = new Map(sessions.map((session) => [session.remoteId ?? session.id, session]));
  const found = bookmarks.filter(
    ({ chatId, excerpt }) => byId.has(chatId) && (every || excerpt.toLowerCase().includes(word)),
  );
  return (every ? found : found.slice(0, SHOWN)).map(({ chatId, messageId, excerpt, turnTime }) => {
    const session = byId.get(chatId)!;
    return {
      type: 'bookmark',
      id: `bookmark:${chatId}:${messageId}`,
      testid: `search-palette-bookmark-row-${messageId}`,
      title: excerpt,
      match: term,
      sub: sessionProjectLabel(session, projects),
      tag: turnTime ? dateOf(turnTime) : undefined,
      run: () => void openSessionPlace({ chatId, messageId }),
    };
  });
}
