/** The session that opens when the one on screen is archived. */
import { useLastSessionStore } from '@/store/last-session';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useUnreadStore } from '@/store/unread-store';
import { listedNow } from '../../projects/consults/consult-chats';
import { unseenFailure, useSeenFailures } from '../seen-failures';
import type { SessionItem } from '../view-model/chat-to-thread-custom';
import { pickArchiveFallback, pickNextNew } from '../view-model/session-fallback';
import { isSessionUnread } from '../view-model/session-unread';

const ALL: ReadonlySet<string> = new Set();

function pick(items: readonly SessionItem[]): string | null {
  const { unread } = useUnreadStore.getState();
  const seen = useSeenFailures.getState();
  return pickNextNew(items, {
    failed: (item) => unseenFailure(seen, item),
    unread: (item) => isSessionUnread(item, unread) || !!(item.custom.sideChatId && unread.has(item.custom.sideChatId)),
  });
}

/** One that is new: waiting, then failed, then finished. Else the last-used or most recent. Sessions of hidden projects come last. */
export function nextSession(loaded: readonly SessionItem[], leaving?: string): string | null {
  const items = listedNow(loaded).filter(({ remoteId }) => leaving === undefined || remoteId !== leaving);
  const { hiddenProjects } = useSidebarPrefs.getState();
  const { lastSessionId } = useLastSessionStore.getState();
  const shown = items.filter((item) => item.custom.noProject || !hiddenProjects.includes(item.custom.projectId));
  return (
    pick(shown) ?? pickArchiveFallback(shown, ALL, lastSessionId) ?? pickArchiveFallback(items, ALL, lastSessionId)
  );
}
