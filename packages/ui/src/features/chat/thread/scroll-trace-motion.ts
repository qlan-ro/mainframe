/**
 * Opt-in diagnostic (part of `scroll-owner-trace.ts`): what the reader sees while the list moves.
 *
 * `wheel`: one wheel event, as its vertical delta and how late it was handled.
 *
 * `jump`: a wheel event found the list more than `JUMP_PX` from where the page last saw it, moved against the wheel,
 * with the content's height unchanged. Nothing the page did explains such a move: the position on screen (WebKit
 * scrolls on its own thread) was not the one the page had. The entry carries the move and the wheel's delta, and the
 * trace is written once the wheel has rested for `QUIET_MS`: writing one blocks the page for a moment, so it never
 * happens under the reader's hand.
 *
 * `stall`: a frame that came late while the reader moved the list or a page landed. WebKit can show only what the
 * main thread has painted, so a late frame under a moving list is where blank areas come from. The entry splits the
 * wait into the time the frame before it took after its callbacks (style, layout, resize callbacks, paint) and the
 * rest (tasks between the two frames: script). The entry's own position, against the entry before it, says how far
 * the list moved meanwhile. Late frames while the list is still (typing, a turn streaming) are not written: there
 * are thousands, and they push everything else out of the buffer.
 *
 * `land`: what the block the reader looks at does when rows land above them (a page of older messages). When the
 * page is announced (`HISTORY_PREPEND_EVENT`, before React commits) and the reader is not following, the block a
 * third of the way down the viewport is remembered with its distance from the viewport's top. From then on each
 * resize, scroll and frame writes how far the block has moved in the viewport since, and the sum of the wheel deltas
 * since. A wheel delta moves the block the other way by as much, so the two add up to 0 while the reader's place is
 * kept; what is left over is the jump they saw. The watch ends after `LAND_FRAMES` frames.
 */
import { HISTORY_PREPEND_EVENT } from './history-prepend-event';
import { readerAnchor, type OwnerState } from './scroll-owner-state';

export type MotionKind = 'wheel' | 'jump' | 'stall' | 'land';
type Note = (kind: MotionKind, detail: string) => void;

/** A frame this late is one the reader can see (three frames at 60 Hz). */
export const STALL_MS = 50;
/** Longer than this the window was hidden or asleep, not busy. */
const AWAY_MS = 2000;
/** The list counts as moving for this long after the reader's last input. */
const MOVING_MS = 250;
export const LAND_FRAMES = 40;
export const JUMP_PX = 48;
export const QUIET_MS = 1000;

const detail = (...values: (number | string)[]) =>
  JSON.stringify(values.map((value) => (typeof value === 'number' ? Math.round(value) : value)));

function watchFrames(note: Note) {
  const channel = typeof MessageChannel === 'undefined' ? null : new MessageChannel();
  let frameAt: number | null = null;
  let callbacksEnd = 0;
  /** How long the frame before this one took once its callbacks had run. */
  let rendered = 0;
  if (channel)
    channel.port1.onmessage = () => {
      rendered = performance.now() - callbacksEnd;
    };
  return {
    /** `movedAt`: when the list last moved under the reader. */
    frame(movedAt: number) {
      const now = performance.now();
      const wait = frameAt === null ? 0 : now - frameAt;
      const moving = frameAt !== null && frameAt - movedAt <= MOVING_MS;
      frameAt = now;
      if (moving && wait >= STALL_MS && wait < AWAY_MS)
        note('stall', detail(wait, rendered, Math.max(0, wait - rendered)));
      callbacksEnd = performance.now();
      // Handled after this frame is rendered: the time until then is the frame's own cost.
      channel?.port2.postMessage(0);
    },
    stop() {
      channel?.port1.close();
      channel?.port2.close();
    },
  };
}

function watchLandings(viewport: HTMLElement, current: OwnerState, note: Note) {
  let watch: { row: HTMLElement; offset: number; wheel: number; frames: number } | null = null;
  const end = (why: string) => {
    watch = null;
    note('land', detail(why));
  };
  const sample = (where: string) => {
    if (!watch) return;
    if (!watch.row.isConnected) return end('lost');
    const moved = watch.row.getBoundingClientRect().top - viewport.getBoundingClientRect().top - watch.offset;
    note('land', detail(where, moved, watch.wheel));
  };
  const begin = (event: Event) => {
    if ((event as CustomEvent<string>).detail !== viewport.dataset.mfChatId || current.following) return;
    const hit = readerAnchor(viewport);
    if (!hit) return;
    watch = { row: hit.row, offset: hit.offset, wheel: 0, frames: LAND_FRAMES };
    note('land', detail('start', hit.offset, 0));
  };
  window.addEventListener(HISTORY_PREPEND_EVENT, begin);
  return {
    sample,
    wheel(deltaY: number) {
      if (watch) watch.wheel += deltaY;
    },
    /** Whether a landing is being watched. */
    frame() {
      if (!watch) return false;
      sample('frame');
      if (watch && --watch.frames <= 0) end('end');
      return true;
    },
    stop() {
      window.removeEventListener(HISTORY_PREPEND_EVENT, begin);
      watch = null;
    },
  };
}

function watchJumps(viewport: HTMLElement, note: Note, found: () => void) {
  let top = viewport.scrollTop;
  let height = viewport.scrollHeight;
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const seen = () => {
    top = viewport.scrollTop;
    height = viewport.scrollHeight;
  };
  return {
    seen,
    wheel(deltaY: number) {
      const moved = viewport.scrollTop - top;
      const against = deltaY !== 0 && moved !== 0 && Math.sign(moved) !== Math.sign(deltaY);
      if (against && Math.abs(moved) > JUMP_PX && viewport.scrollHeight === height) {
        note('jump', detail(moved, deltaY));
        pending = true;
      }
      seen();
      if (!pending) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        pending = false;
        found();
      }, QUIET_MS);
    },
    stop: () => clearTimeout(timer),
  };
}

/**
 * Starts the watches for one transcript. `sample` is for the owner's own entries (a resize, a scroll): what the
 * reader's block shows right after them. `seen` is for every point where the page has just read the position, so a
 * move the page knows about is never taken for a jump. `frame` runs once per frame. `jumped` runs when a jump was
 * found and the wheel has rested.
 */
export function watchMotion(viewport: HTMLElement, current: OwnerState, note: Note, jumped: () => void) {
  const frames = watchFrames(note);
  const landings = watchLandings(viewport, current, note);
  const jumps = watchJumps(viewport, note, jumped);
  let movedAt = -Infinity;
  const wheel = (event: WheelEvent) => {
    movedAt = performance.now();
    landings.wheel(event.deltaY);
    note('wheel', detail(event.deltaY, movedAt - event.timeStamp));
    jumps.wheel(event.deltaY);
  };
  // In the capture phase: ahead of the owner's own wheel listener, whose entry would mark the position as seen.
  viewport.addEventListener('wheel', wheel, { passive: true, capture: true });
  return {
    sample(where: string) {
      if (where === 'scroll' && !current.following) movedAt = performance.now();
      landings.sample(where);
    },
    seen: jumps.seen,
    frame() {
      if (landings.frame()) movedAt = performance.now();
      frames.frame(movedAt);
    },
    stop() {
      viewport.removeEventListener('wheel', wheel, { capture: true });
      frames.stop();
      landings.stop();
      jumps.stop();
    },
  };
}
