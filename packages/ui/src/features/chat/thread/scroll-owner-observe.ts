/**
 * What the scroll owner (`use-scroll-owner.ts`) does on each resize, scroll and reader input of its viewport.
 * Returns the function that stops observing.
 */
import { AT_BOTTOM_PX, isAtBottom } from './bottom-pin';
import { listenForScrollInput } from './scroll-owner-input';
import {
  cancelRecovery,
  layoutChanged,
  layoutExplains,
  sampleLayout,
  seen,
  wantsDown,
  type OwnerState,
} from './scroll-owner-state';
import { registerTraceOwner, type PinReason, type ReleaseReason } from './scroll-owner-trace';
import { registerLayoutCheck } from './transcript-gestures';

interface Actions {
  publish: () => void;
  release: (reason: ReleaseReason) => void;
  pinToBottom: (reason: PinReason) => void;
}

function resizeHandler(viewport: HTMLElement, content: HTMLElement, current: OwnerState, { publish }: Actions) {
  return () => {
    if (viewport.clientHeight === 0) return;
    const pending = current.restore;
    current.restore = null;
    const near = current.near;
    current.near = null;
    if (near?.row.isConnected) {
      const moved = near.row.getBoundingClientRect().top - content.getBoundingClientRect().top - near.at;
      // The browser held the reader when scrollTop followed the content; otherwise add what it missed.
      const held = viewport.scrollTop - near.scrollTop > moved / 2;
      if (moved >= 0.5 && !held) viewport.scrollBy({ top: moved, behavior: 'instant' });
    } else if (pending?.row.isConnected && !current.following) {
      viewport.scrollTop +=
        pending.row.getBoundingClientRect().top - viewport.getBoundingClientRect().top - pending.offset;
    }
    // While a recovery is pending the owner does not write: an absolute write would drop wheel input in flight.
    if (current.following && !current.recovery) viewport.scrollTop = viewport.scrollHeight;
    current.trace?.note(current.recovery ? 'held' : 'resize');
    seen(current, viewport);
    publish();
  };
}

/**
 * A move up nothing explains, made while the content grew, may be WebKit's: it moves the position during growth in
 * ways the sampled layouts cannot account for (#519, 56 px on 68 px of growth with no input). It may also be the
 * reader's threaded scroll, whose wheel event comes later. So wait until the next frame has passed (the first frame
 * callback can run in the frame this scroll event came in), holding follow writes; reader input, a jump, a pin or
 * teardown cancels it. If nothing did, pin again once.
 */
function deferRelease(current: OwnerState, { release, pinToBottom }: Actions) {
  if (current.recovery) return;
  current.trace?.note('defer');
  current.recovery = requestAnimationFrame(() => {
    current.recovery = requestAnimationFrame(() => {
      current.recovery = 0;
      if (!current.following) return;
      if (current.pressing) release('drag');
      else pinToBottom('recover');
    });
  });
}

function scrollHandler(viewport: HTMLElement, current: OwnerState, actions: Actions) {
  const { publish, release, pinToBottom } = actions;
  return () => {
    const top = viewport.scrollTop;
    const bottom = viewport.scrollHeight - viewport.clientHeight - top;
    current.trace?.note('scroll');
    if (current.following && top < current.lastTop - 1 && bottom > AT_BOTTOM_PX) {
      // A layout the resize callback has not seen moved it (the browser clamped or anchored the position between
      // frames, #519): the reader is still at the tail. A move up with no layout change behind it, or with a pointer
      // held down (a selection drag), is not the browser's: the reader left the tail. Find and jumps release first.
      if (layoutExplains(current, viewport, top)) {
        current.trace?.note('clamp');
        viewport.scrollTop = viewport.scrollHeight;
      } else if (!current.pressing && layoutChanged(current, viewport)) deferRelease(current, actions);
      else release(current.pressing ? 'drag' : 'scroll');
    } else if (!current.following && bottom <= AT_BOTTOM_PX && top > current.lastTop && wantsDown(current)) {
      // Only the reader's own recent downward scroll into the bottom: content shrinking below clamps the position
      // there too, moving it up, and that asks for nothing (#521).
      pinToBottom('down');
    }
    seen(current, viewport);
    publish();
  };
}

/**
 * A record is for the commit that follows it: its resize comes in the next frame. Once rows have changed and that
 * frame has passed, a record nobody used belongs to a change that moved nothing; drop it, or a later resize would
 * use it. Tied to the DOM change, not to the clock, so a slow commit keeps its record.
 */
function staleHandler(current: OwnerState) {
  return () => {
    if (!current.near && !current.restore) return;
    cancelAnimationFrame(current.staleFrame);
    current.staleFrame = requestAnimationFrame(() => {
      current.staleFrame = requestAnimationFrame(() => {
        current.staleFrame = 0;
        current.near = null;
        current.restore = null;
      });
    });
  };
}

/** What below the viewport can change its height: rows, text, and the styles an autosizing field sets. */
const FOOTER_CHANGES: MutationObserverInit = {
  childList: true,
  subtree: true,
  characterData: true,
  attributeFilter: ['style', 'class', 'hidden'],
};

function observeLayout(viewport: HTMLElement, content: HTMLElement, current: OwnerState, footer: HTMLElement | null) {
  const unregisterLayout = registerLayoutCheck(viewport, (top) =>
    current.following ? layoutExplains(current, viewport, top) : isAtBottom(viewport),
  );
  const stale = staleHandler(current);
  const left = (records: MutationRecord[]) => records.some((record) => record.removedNodes.length > 0);
  const sample = (where: 'sample' | 'footer', removed: boolean) => {
    sampleLayout(current, viewport, removed);
    current.trace?.note(removed ? `${where}:left` : where);
  };
  const mutations = new MutationObserver((records) => {
    sample('sample', left(records));
    stale();
  });
  mutations.observe(content, { childList: true, subtree: true });
  // The footer resizes the viewport: the composer clearing, a queued row, the activity strip (#519). Nodes leaving
  // it count as rows leaving the content do: while a strip's rows are out and their replacements not in yet, the
  // footer is shorter, the viewport taller, and the position is clamped by what left.
  const footerMutations = new MutationObserver((records) => sample('footer', left(records)));
  if (footer) footerMutations.observe(footer, FOOTER_CHANGES);
  return () => {
    unregisterLayout();
    mutations.disconnect();
    footerMutations.disconnect();
  };
}

export function observeScrollOwner(
  viewport: HTMLElement,
  content: HTMLElement,
  current: OwnerState,
  actions: Actions,
  footer: HTMLElement | null = null,
) {
  seen(current, viewport);
  const unregisterTrace = viewport.hasAttribute('data-mf-chat-thread')
    ? registerTraceOwner(viewport, content, current, footer)
    : undefined;
  const stopLayout = observeLayout(viewport, content, current, footer);
  const onScroll = scrollHandler(viewport, current, actions);
  const observer = new ResizeObserver(resizeHandler(viewport, content, current, actions));
  observer.observe(content);
  observer.observe(viewport);
  viewport.addEventListener('scroll', onScroll, { passive: true });
  const stopInput = listenForScrollInput(viewport, {
    release: actions.release,
    end: () => actions.pinToBottom('end'),
    down: () => {
      current.downAt = performance.now();
      if (isAtBottom(viewport)) actions.pinToBottom('down');
    },
    press: (down) => {
      current.pressing = down;
      current.trace?.note(down ? 'press' : 'lift');
      if (down && current.recovery) actions.release('drag');
    },
  });
  return () => {
    cancelRecovery(current);
    current.pressing = false;
    unregisterTrace?.();
    stopLayout();
    observer.disconnect();
    viewport.removeEventListener('scroll', onScroll);
    stopInput();
  };
}
