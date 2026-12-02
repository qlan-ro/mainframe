/**
 * Keeps one isolated renderer (todo #437) over its row. The renderer is a
 * native view composited above the app, so the row's slot is only a place
 * holder: the renderer opens at the slot's rect, is clipped to the part of
 * the slot every scrolling ancestor shows, hides while a menu or dialog
 * overlaps it, and closes with the slot. It opens only once the slot is on
 * screen (`visible`) and, read again right before the open, shows a positive
 * area; the frame unmounts the slot when it leaves.
 *
 * The slot can move without any event: a row above it grows, the composer
 * resizes the transcript, a banner appears. So while the renderer is open the
 * hook reads the placement every animation frame and sends it only when it
 * changed. Reading a few rects from a laid-out page is cheap, the host hears
 * only real moves, and WebKit stops the frames while the window is hidden.
 *
 * Native calls are chained: a move can never reach the host before its open,
 * and a close always comes last. An open the host refuses goes to
 * `onOpenFailed`, so the row can say so and offer a retry.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { getUiZoom } from '@/lib/tauri/bridge';
import {
  htmlPreviewClose,
  htmlPreviewOpen,
  htmlPreviewPlace,
  type Placement,
  type Rect,
} from '@/lib/tauri/html-preview';
import { previewIsOccluded } from '@/features/preview/use-preview-occlusion';

let rendererSeq = 0;

function clips(style: CSSStyleDeclaration): boolean {
  return style.overflowX !== 'visible' || style.overflowY !== 'visible';
}

/** Whether a placement shows any of the page: its frame and clip overlap with a positive area (`layout` in `policy.rs`). */
export function showsArea({ frame, clip }: Placement): boolean {
  const w = Math.min(frame.x + frame.w, clip.x + clip.w) - Math.max(frame.x, clip.x);
  const h = Math.min(frame.y + frame.h, clip.y + clip.h) - Math.max(frame.y, clip.y);
  return w > 0 && h > 0;
}

const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

function samePlacement(a: Placement | null, b: Placement | null): boolean {
  if (!a || !b) return a === b;
  return sameRect(a.frame, b.frame) && sameRect(a.clip, b.clip);
}

/** The slot's rect, and what of the window its scrolling ancestors leave in view, in window-logical pixels. */
export function placementOf(slot: HTMLElement): Placement | null {
  if (!slot.isConnected) return null;
  const box = slot.getBoundingClientRect();
  // Inside the slot's border, so the border stays drawn around the page.
  const frame = {
    left: box.left + slot.clientLeft,
    top: box.top + slot.clientTop,
    width: slot.clientWidth,
    height: slot.clientHeight,
  };
  if (frame.width === 0 || frame.height === 0) return null;
  let left = 0;
  let top = 0;
  let right = window.innerWidth;
  let bottom = window.innerHeight;
  for (let node = slot.parentElement; node; node = node.parentElement) {
    if (!clips(getComputedStyle(node))) continue;
    const r = node.getBoundingClientRect();
    left = Math.max(left, r.left);
    top = Math.max(top, r.top);
    right = Math.min(right, r.right);
    bottom = Math.min(bottom, r.bottom);
    if (node.hasAttribute('data-mf-chat-thread')) {
      const footer = node.querySelector(':scope > [data-preview-clip-footer]');
      if (footer) bottom = Math.min(bottom, footer.getBoundingClientRect().top);
    }
  }
  const visibleLeft = Math.max(left, frame.left);
  const visibleTop = Math.max(top, frame.top);
  const visibleRight = Math.min(right, frame.left + frame.width);
  const visibleBottom = Math.min(bottom, frame.top + frame.height);
  if (previewIsOccluded(new DOMRect(visibleLeft, visibleTop, visibleRight - visibleLeft, visibleBottom - visibleTop))) {
    return null;
  }
  // Under UI page zoom a CSS pixel is `zoom` window-logical pixels.
  const z = getUiZoom();
  const scale = (x: number, y: number, w: number, h: number): Rect => ({ x: x * z, y: y * z, w: w * z, h: h * z });
  return {
    frame: scale(frame.left, frame.top, frame.width, frame.height),
    clip: scale(left, top, Math.max(0, right - left), Math.max(0, bottom - top)),
  };
}

interface RendererOptions {
  /** The slot is on screen. Nothing opens before it is. */
  visible: boolean;
  /** The host refused to open the page; the message says why. */
  onOpenFailed: (message: string) => void;
}

/**
 * Opens renderer `id` once `read` gives a placement that shows some of the
 * page, then sends each change of placement, every animation frame, until the
 * returned cleanup closes it. Calls are chained, so the close comes last.
 */
function trackSlot(
  id: string,
  document: string,
  read: () => Placement | null,
  onOpenFailed: (message: string) => void,
): () => void {
  let live = true;
  let opened = false;
  let sent: Placement | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  const enqueue = (op: () => Promise<unknown>, what: string) => {
    chain = chain.then(op).catch((err: unknown) => console.warn(`[html-preview] ${what}`, err));
  };
  const open = (placement: Placement) => {
    opened = true;
    sent = placement;
    chain = htmlPreviewOpen(id, document, placement).catch((err: unknown) => {
      console.warn('[html-preview] open', err);
      if (live) onOpenFailed(err instanceof Error ? err.message : String(err));
    });
  };
  let raf = 0;
  const track = () => {
    raf = requestAnimationFrame(track);
    const placement = read();
    if (!opened) {
      if (placement && showsArea(placement)) open(placement);
      return;
    }
    if (samePlacement(placement, sent)) return;
    sent = placement;
    enqueue(() => htmlPreviewPlace(id, placement), 'place');
  };
  track();
  return () => {
    live = false;
    cancelAnimationFrame(raf);
    if (opened) enqueue(() => htmlPreviewClose(id), 'close');
  };
}

export function useIsolatedRenderer(
  slotRef: RefObject<HTMLElement | null>,
  document: string,
  { visible, onOpenFailed }: RendererOptions,
): void {
  const [id] = useState(() => `preview-${++rendererSeq}`);
  const onOpenFailedRef = useRef(onOpenFailed);
  useEffect(() => {
    onOpenFailedRef.current = onOpenFailed;
  }, [onOpenFailed]);

  useEffect(() => {
    if (!visible) return;
    const read = () => (slotRef.current ? placementOf(slotRef.current) : null);
    return trackSlot(id, document, read, (message) => onOpenFailedRef.current(message));
  }, [id, document, slotRef, visible]);
}
