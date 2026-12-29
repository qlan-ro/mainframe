/**
 * pickArchiveFallback — which session to activate when the current one is
 * archived, or when an archive bumped us onto an empty new-thread draft (aui
 * calls `switchToNewThread()` off the archived thread before marking it archived).
 *
 * Two-tier, mirroring boot (`pickInitialSession`): the last-used session if it is
 * still live and non-archived, else the most-recently-updated non-archived
 * session — preferring the active project filter, widening to all sessions only
 * when the project scope has no live chats left. Returns null when nothing remains to
 * open (the caller then leaves the empty new-thread surface up).
 *
 * Pure.
 */
import { matchesProjectScope } from '../filter/apply-session-filters';
import type { SessionItem } from './chat-to-thread-custom';
import { pickInitialSession } from './initial-session';
import { sessionStatus } from './session-status';

export function pickArchiveFallback(
  items: readonly SessionItem[],
  projectIds: ReadonlySet<string>,
  preferredRemoteId?: string | null,
): string | null {
  const inProject = projectIds.size > 0 ? items.filter((i) => matchesProjectScope(i, projectIds)) : items;
  return pickInitialSession(inProject, preferredRemoteId) ?? pickInitialSession(items, preferredRemoteId);
}

interface News {
  /** A failure the person has not seen. */
  failed: (item: SessionItem) => boolean;
  unread: (item: SessionItem) => boolean;
}

/** The next session with something new: one that waits, then one that failed, then one that finished. The latest of each. */
export function pickNextNew(items: readonly SessionItem[], { failed, unread }: News): string | null {
  const status = (item: SessionItem) => sessionStatus(item.custom);
  const kinds = [
    (item: SessionItem) => status(item) === 'needs-you',
    failed,
    (item: SessionItem) => status(item) === 'idle' && unread(item),
  ];
  for (const isKind of kinds) {
    const next = pickInitialSession(items, null, isKind);
    if (next) return next;
  }
  return null;
}
