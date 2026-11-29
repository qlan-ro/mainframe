import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ACTIVITY_JUMP_EVENT, type ActivityJump } from '@/features/session-panel/activity-source';
import { useFindInChatStore } from '../find/find-in-chat-store';
import type { TranscriptScrollController } from './transcript-scroll-context';

/** Rows mounted at once: the newest, so the tail is on screen at the first frame. */
export const FIRST_ROWS = 6;
/** Rows added per step while the rest of the window lands above. */
export const STEP_ROWS = 12;
/**
 * Before paint, at most this many passes may mount a slice, each larger than the last (12, 24, 48, then
 * `MAX_LAYOUT_STEP`), so a tail that is a long run of near-empty rows (a folded turn draws most of its
 * messages as 1 px slices) neither throws React's update-depth error nor mounts hundreds of rows before
 * the first frame. What is still missing lands in the task-sized slices below, and each of those slices
 * starts a new budget: a frame can run up to this many passes again while the content still does not
 * overflow.
 */
export const MAX_LAYOUT_PASSES = 8;
const MAX_LAYOUT_STEP = 96;
const PAGE_STEP_ROWS = 2;
const WHEEL_IDLE_MS = 80;

interface Row {
  id: string;
}

/**
 * Where to go on from when the first mounted row `gone` is no longer in `rows`: the first row at or after its place
 * in the full list (`orderOf`). When it left the full list too (the window changed), the first row that was already
 * mounted and is still there, so nothing mounted is mounted again; a fresh tail only when none is left.
 */
function resumeAt(
  rows: readonly Row[],
  gone: string,
  orderOf: (id: string) => number | undefined,
  mounted: ReadonlySet<string>,
): number {
  const place = orderOf(gone);
  let next = place === undefined ? -1 : rows.findIndex((row) => (orderOf(row.id) ?? -1) >= place);
  if (next < 0) next = rows.findIndex((row) => mounted.has(row.id));
  return next >= 0 ? next : Math.max(0, rows.length - FIRST_ROWS);
}

function useWheelIdle(viewport: HTMLElement | null | undefined) {
  const active = useRef(false);
  useEffect(() => {
    active.current = false;
    if (!viewport) return;
    let idle: ReturnType<typeof setTimeout>;
    const wheel = (event: WheelEvent) => {
      if (event.deltaY === 0) return;
      active.current = true;
      clearTimeout(idle);
      idle = setTimeout(() => {
        active.current = false;
      }, WHEEL_IDLE_MS);
    };
    viewport.addEventListener('wheel', wheel, { passive: true, capture: true });
    return () => {
      clearTimeout(idle);
      viewport.removeEventListener('wheel', wheel, true);
    };
  }, [viewport]);
  return active;
}

/**
 * Tail-first mount. The first window mounts its newest `FIRST_ROWS` rows, then the rest lands
 * above them `STEP_ROWS` at a time, one slice per task. A reader at the tail stays there (the owner
 * follows); a reader who has already moved up near the top is re-anchored per slice
 * (`beforePrepend`, committed in the same task by `flushSync`, so nothing that streams in between
 * can use the owner's record up). A jump to a row, and Find in the chat that owns it, show every
 * row: closing Find keeps them mounted. A page that lands during opening joins the rows still to come.
 * After opening, the owner records the landing before the first page slice commits.
 *
 * The newest rows must fill the viewport before the first paint: if they are shorter, they would
 * paint at the top of an empty list and jump to the bottom when the next slice made it overflow.
 * So while the content does not overflow the viewport and rows are still waiting, the next slice
 * mounts in a layout effect (committed before paint), until it overflows or the window runs out.
 */
export function useTailFirstRows<T extends Row>(
  rows: T[],
  scroll: TranscriptScrollController | null,
  /** A row's place in the full list, including rows `rows` leaves out (a folded turn's empty messages). */
  orderOf: (id: string) => number | undefined,
): T[] {
  const prependVersion = scroll?.getPrependVersion?.() ?? 0;
  const [state, setState] = useState({
    startId: null as string | null,
    done: false,
    prependVersion,
    page: false,
  });
  const wheelActive = useWheelIdle(scroll?.viewport);
  const previousFirst = useRef<string | undefined>(undefined);
  const findOpen = useFindInChatStore((s) => s.isOpen) && scroll?.findOwner === true;
  if (prependVersion !== state.prependVersion && rows[0]?.id !== previousFirst.current) {
    const oldStart = rows.findIndex((row) => row.id === previousFirst.current);
    // WebKit can apply wheel deltas during a prepend correction. Keep the mounted boundary until idle.
    const start = Math.max(0, oldStart - (wheelActive.current ? 0 : PAGE_STEP_ROWS));
    if (state.done && start > 0 && !findOpen) {
      setState({ startId: rows[start]!.id, done: false, page: true, prependVersion });
    } else {
      setState({ ...state, prependVersion });
    }
  }
  if (!state.done && state.startId === null && rows.length > 0) {
    const start = Math.max(0, rows.length - FIRST_ROWS);
    setState({ ...state, startId: rows[start]!.id, done: start === 0 });
  }
  /** The rows the last commit mounted. */
  const mounted = useRef<ReadonlySet<string>>(new Set());
  let found = state.startId === null ? -1 : rows.findIndex((row) => row.id === state.startId);
  if (found < 0 && !state.done && state.startId !== null && rows.length > 0) {
    // The first mounted row left the list (its turn folded it away, the window changed): go on from the nearest row
    // still there at or after it, never from the top, which would mount the whole window in one commit (#517).
    found = resumeAt(rows, state.startId, orderOf, mounted.current);
    setState({ ...state, startId: rows[found]!.id, done: found === 0 });
  }
  const startIndex = state.done || found < 0 ? 0 : found;
  const layoutPasses = useRef(0);
  const latest = useRef({ rows, scroll });
  latest.current = { rows, scroll };
  const chatId = scroll?.chatId;
  useEffect(() => {
    const showAll = () => setState((current) => (current.done ? current : { ...current, done: true }));
    const jump = (event: Event) => {
      if ((event as CustomEvent<ActivityJump>).detail.chatId === chatId) showAll();
    };
    window.addEventListener(ACTIVITY_JUMP_EVENT, jump);
    return () => window.removeEventListener(ACTIVITY_JUMP_EVENT, jump);
  }, [chatId]);
  useEffect(() => {
    if (findOpen) setState((current) => (current.done ? current : { ...current, done: true }));
  }, [findOpen]);
  useEffect(() => {
    if (startIndex <= 0) return;
    let frame = 0;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (state.page && wheelActive.current) {
          timer = setTimeout(schedule, 0);
          return;
        }
        layoutPasses.current = 0;
        const { rows: all, scroll: owner } = latest.current;
        const at = all.findIndex((row) => row.id === state.startId);
        if (at <= 0) return;
        owner?.beforePrepend?.();
        const next = Math.max(0, at - (state.page ? PAGE_STEP_ROWS : STEP_ROWS));
        flushSync(() => setState((current) => ({ ...current, startId: all[next]!.id, done: next === 0 })));
      });
    };
    timer = setTimeout(schedule, 0);
    return () => {
      clearTimeout(timer);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [startIndex, state.startId, state.page, wheelActive]);
  const pending = startIndex > 0;
  const shown = pending ? rows.slice(startIndex) : rows;
  useLayoutEffect(() => {
    previousFirst.current = rows[0]?.id;
    mounted.current = new Set(shown.map((row) => row.id));
  });
  const wasPending = useRef(false);
  useLayoutEffect(() => {
    // The pass that mounts the last rows ends the mount: it must still bring the tail into view before paint.
    const finished = wasPending.current && !pending;
    wasPending.current = pending;
    if (!pending && !finished) return;
    const viewport = scroll?.viewportElement.current;
    if (!viewport || viewport.clientHeight === 0) return;
    // The owner's resize observer is created after the first paint, so keep the tail in view from here.
    scroll?.followNow?.();
    if (state.page || finished || viewport.scrollHeight > viewport.clientHeight) return;
    if (layoutPasses.current >= MAX_LAYOUT_PASSES) return;
    const at = rows.findIndex((row) => row.id === state.startId);
    if (at <= 0) return;
    const step = Math.min(MAX_LAYOUT_STEP, STEP_ROWS * 2 ** layoutPasses.current);
    layoutPasses.current++;
    const next = Math.max(0, at - step);
    setState({ ...state, startId: rows[next]!.id, done: next === 0 });
  });
  const setPending = scroll?.tailPending?.set;
  useEffect(() => {
    setPending?.(pending);
    return () => setPending?.(false);
  }, [pending, setPending]);
  return shown;
}
