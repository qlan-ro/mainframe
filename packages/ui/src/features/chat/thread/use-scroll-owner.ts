/**
 * The one owner of the transcript's scroll position, for both transcript lists.
 * Browser scroll anchoring
 * (`overflow-anchor: auto`) keeps the reader's place when rows above them change
 * height or a page lands; this hook only:
 *
 * - positions at the tail before the first paint, and again on a chat switch,
 * - follows the bottom by writing the position inside the resize callback, in the frame
 *   the content grew,
 * - releases follow on reader input that moves up (wheel, touch, scroll keys), on opening a row,
 *   on a jump to a row, and on any scroll that moves up by itself (Find, a programmatic jump),
 * - takes follow back only on the reader's downward input that reaches the bottom, the End key,
 *   the jump button, or the user's own send (`controller/user-sent.ts`). Never on a scroll event
 *   at the bottom by itself: WebKit delivers a wheel event after its threaded scroll, so a follow write can
 *   land at the bottom between the two and would re-pin a reader who just left. Downward input counts only
 *   while it is recent (`DOWN_INTENT_MS`) and only for a scroll that moved down: content that shrinks below
 *   the reader clamps the position to the bottom (a turn folding, a run of reads folding), and that is no
 *   reader asking to follow (#521),
 * - keeps following through a move up that a layout change explains, made before the resize callback saw it:
 *   when something reads layout between React's commit and the frame, the browser clamps or anchors the
 *   position there, and its scroll event arrives before the resize callback. Only a layout change that explains
 *   the move keeps follow: a move that stops at or below the lowest bottom position since the owner last acted
 *   (sampled in a microtask whenever the rows or the footer change: a composer that clears and then takes a queued
 *   row moves the viewport both ways before the frame; layouts within one task are not sampled), or a move no
 *   larger than the combined content shrinkage and viewport growth (`layoutExplains`). When rows left the content, the
 *   position found right after counts as such a bottom: a layout with the rows gone and their replacements not in
 *   yet clamps it by their height, and by the time anything samples the content is as high as before or higher
 *   (steps folding into one row, a turn ending). A move up nothing explains while
 *   the content or viewport changed (WebKit moves the position during growth by more than any sample) waits until
 *   the next frame has passed, holding follow writes: reader input, a held pointer (a selection drag), a jump or a
 *   pin in that window decides, and otherwise the owner pins again. With no layout change it releases at once (#519),
 * - corrects a page that lands within a viewport of the top (or a slice of the opening window)
 *   where the browser did not hold the reader: the block they read is recorded in content
 *   coordinates before the commit, and after layout whatever shift the browser did not apply is
 *   added with a relative `scrollBy`, which keeps the wheel input in flight (an absolute
 *   `scrollTop` write drops it). Measured in the proof rig (`docs/research/2026-11-26-transcript-list-rig.md`, 9.7),
 * - re-applies a measured anchor once after a page lands on an engine without `overflow-anchor`
 *   or at offset 0,
 * - says while such a correction is pending (`landing`): the rows are in and the position is still the old one, so
 *   a reader who was at the top reads as at the top of the new page, and the gesture that loads an older page
 *   (`EarlierMessages`) must not take that for them asking again,
 * - treats a window around a jump target (`away`) as somewhere other than the tail: follow stays
 *   off in it (its bottom is not the live bottom), it opens at its top, and coming back to the tail
 *   pins to the bottom.
 *
 * `openAt: 'top'` is for a view read from its start (a sub-agent's tab): it opens where the
 * browser puts it and does not follow until the reader scrolls down to the bottom.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ACTIVITY_JUMP_EVENT, type ActivityJump } from '@/features/session-panel/activity-source';
import { onUserSent } from '../controller/user-sent';
import { isAtBottom } from './bottom-pin';
import { HISTORY_PREPEND_EVENT } from './history-prepend-event';
import { readingPlace, returnToPlace, type ReadingPlace } from './reading-place';
import { anchoringSupported } from './scroll-anchoring';
import { observeScrollOwner } from './scroll-owner-observe';
import { cancelRecovery, createFlag, createOwnerState, readerAnchor, seen } from './scroll-owner-state';
import type { PinReason, ReleaseReason } from './scroll-owner-trace';
import type { TranscriptScrollController } from './transcript-scroll-context';

export { DOWN_INTENT_MS } from './scroll-owner-state';

export function useScrollOwner(
  threadId: string | null,
  chatId: string | undefined,
  {
    findOwner = false,
    shadcn = false,
    away = false,
    openAt = 'tail',
  }: { findOwner?: boolean; shadcn?: boolean; away?: boolean; openAt?: 'tail' | 'top' } = {},
) {
  const atTail = openAt === 'tail';
  const [viewport, setViewportState] = useState<HTMLDivElement | null>(null);
  const [content, setContentState] = useState<HTMLDivElement | null>(null);
  /** What sits under the viewport and changes its height (the thread footer); optional. */
  const [footer, setFooter] = useState<HTMLElement | null>(null);
  const viewportElement = useRef<HTMLDivElement | null>(null);
  const contentElement = useRef<HTMLDivElement | null>(null);
  // Set when the element attaches, so layout effects of this component already see it.
  // A kept chat that leaves the screen lets go of its refs and gets the same elements back: its rows must not see that.
  const setViewport = useCallback((element: HTMLDivElement | null) => {
    viewportElement.current = element;
    if (element) setViewportState(element);
  }, []);
  const setContent = useCallback((element: HTMLDivElement | null) => {
    contentElement.current = element;
    if (element) setContentState(element);
  }, []);
  const state = useRef(createOwnerState(atTail && !away, away));
  /** Where the reader was when this chat left the screen; null for one who followed the bottom. */
  const place = useRef<(ReadingPlace & { threadId: string | null }) | null>(null);
  const publish = useCallback(() => {
    const current = state.current;
    const el = viewportElement.current;
    const pinned = current.following || (el ? isAtBottom(el) : true);
    if (pinned === current.published) return;
    current.published = pinned;
    current.listeners.forEach((listener) => listener());
  }, []);
  const pin = useCallback(
    (reason: PinReason) => {
      const current = state.current;
      cancelRecovery(current);
      current.following = !current.away;
      current.downAt = 0;
      current.trace?.note(`pin:${reason}`);
      const el = viewportElement.current;
      if (el) {
        el.scrollTop = el.scrollHeight;
        seen(current, el);
      }
      publish();
    },
    [publish],
  );
  /** The jump button's and the rig's entry point. */
  const pinToBottom = useCallback(() => pin('button'), [pin]);
  const release = useCallback(
    (reason: ReleaseReason) => {
      const current = state.current;
      cancelRecovery(current);
      current.following = false;
      current.downAt = 0;
      current.trace?.note(`release:${reason}`);
      publish();
    },
    [publish],
  );
  /** Before rows land above the reader (a page, or a slice of the opening window). */
  const beforePrepend = useCallback(() => {
    const current = state.current;
    const el = viewportElement.current;
    const contentEl = contentElement.current;
    if (!el || current.following) return;
    // A drop scheduled for an earlier record (a slice's) must not clear this one's.
    cancelAnimationFrame(current.staleFrame);
    current.staleFrame = 0;
    current.near = null;
    current.restore = null;
    const hit = readerAnchor(el);
    if (!hit) return;
    if (contentEl && el.scrollTop < el.clientHeight) {
      current.near = {
        row: hit.row,
        at: hit.row.getBoundingClientRect().top - contentEl.getBoundingClientRect().top,
        scrollTop: el.scrollTop,
      };
    } else if (!anchoringSupported()) current.restore = hit;
  }, []);
  /** A record taken before rows landed is still waiting for its resize (`resizeHandler` uses it, `staleHandler` drops it). */
  const landing = useCallback(() => state.current.near !== null || state.current.restore !== null, []);
  /** Keeps the owner at the tail from a layout effect, for rows that land before the resize observer exists. */
  const followNow = useCallback(() => {
    const el = viewportElement.current;
    if (!el || !state.current.following || state.current.recovery) return;
    el.scrollTop = el.scrollHeight;
    state.current.trace?.note('follow:layout');
    seen(state.current, el);
  }, []);
  useLayoutEffect(() => {
    const current = state.current;
    current.near = null;
    current.restore = null;
    cancelAnimationFrame(current.staleFrame);
    const left = place.current;
    place.current = null;
    const el = viewportElement.current;
    if (el && left && left.threadId === threadId) {
      returnToPlace(el, left);
      seen(current, el);
    } else if (atTail && !current.away) pin('open');
    // Runs as the chat leaves the screen, while its rows are still laid out.
    return () => {
      const leaving = viewportElement.current;
      place.current = leaving && !current.following ? { threadId, ...readingPlace(leaving) } : null;
    };
  }, [threadId, pin, atTail]);
  const wasAway = useRef(away);
  useLayoutEffect(() => {
    state.current.away = away;
    if (wasAway.current === away) return;
    wasAway.current = away;
    const current = state.current;
    current.near = null;
    current.restore = null;
    cancelAnimationFrame(current.staleFrame);
    if (!away) {
      pin('away');
      return;
    }
    // The rows are another window: the old position means nothing in it. The jump that asked for it scrolls on.
    release('away');
    const el = viewportElement.current;
    if (el) {
      el.scrollTop = 0;
      current.lastTop = 0;
    }
  }, [away, pin, release]);
  useEffect(() => (threadId == null ? undefined : onUserSent(threadId, () => pin('send'))), [threadId, pin]);
  useEffect(() => () => cancelAnimationFrame(state.current.staleFrame), []);
  useEffect(() => {
    const jump = (event: Event) => {
      if ((event as CustomEvent<ActivityJump>).detail.chatId === chatId) release('jump');
    };
    const prepend = (event: Event) => {
      if ((event as CustomEvent<string>).detail === chatId) beforePrepend();
    };
    window.addEventListener(ACTIVITY_JUMP_EVENT, jump);
    window.addEventListener(HISTORY_PREPEND_EVENT, prepend);
    return () => {
      window.removeEventListener(ACTIVITY_JUMP_EVENT, jump);
      window.removeEventListener(HISTORY_PREPEND_EVENT, prepend);
    };
  }, [chatId, release, beforePrepend]);
  useEffect(() => {
    if (!viewport || !content) return;
    return observeScrollOwner(viewport, content, state.current, { publish, release, pinToBottom: pin }, footer);
  }, [viewport, content, footer, publish, release, pin, chatId, threadId]);
  const subscribePinned = useCallback((listener: () => void) => {
    const { listeners } = state.current;
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  const tailPending = useMemo(() => createFlag(), []);
  const isFollowing = useCallback(() => state.current.following, []);
  const isPinned = useCallback(() => state.current.published, []);
  const pinned = useMemo(() => ({ get: isPinned, subscribe: subscribePinned }), [isPinned, subscribePinned]);
  const controller: TranscriptScrollController = useMemo(
    () => ({
      owned: true,
      shadcn,
      viewport,
      viewportElement,
      isFollowing,
      isInteracting: () => false,
      beginInteraction: () => () => undefined,
      beforePrepend,
      landing,
      followNow,
      chatId,
      findOwner,
      tailPending,
      pinned,
    }),
    [viewport, isFollowing, beforePrepend, landing, followNow, chatId, findOwner, shadcn, tailPending, pinned],
  );
  return { controller, setViewport, setContent, setFooter, isPinned, subscribePinned, pinToBottom };
}
