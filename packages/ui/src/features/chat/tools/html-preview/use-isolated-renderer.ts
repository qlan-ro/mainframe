/**
 * Keeps one isolated renderer (todo #437) over its row. The renderer is a
 * native view composited above the app, so the row's slot is only a place
 * holder: the renderer opens at the slot's rect, follows it on scroll and
 * resize, is clipped to the part of the slot every scrolling ancestor shows,
 * hides while a menu or dialog overlaps it, and closes with the slot. It
 * opens only once the slot is on screen (`visible`); the frame unmounts the
 * slot when it leaves.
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
import { usePreviewOcclusion } from '@/features/preview/use-preview-occlusion';

let rendererSeq = 0;

function clips(style: CSSStyleDeclaration): boolean {
  return style.overflowX !== 'visible' || style.overflowY !== 'visible';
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

export function useIsolatedRenderer(
  slotRef: RefObject<HTMLElement | null>,
  document: string,
  { visible, onOpenFailed }: RendererOptions,
): void {
  const [id] = useState(() => `preview-${++rendererSeq}`);
  const occluded = usePreviewOcclusion(slotRef, true);
  const occludedRef = useRef(occluded);
  const placeRef = useRef<() => void>(() => {});
  const onOpenFailedRef = useRef(onOpenFailed);
  useEffect(() => {
    onOpenFailedRef.current = onOpenFailed;
  }, [onOpenFailed]);

  useEffect(() => {
    if (!visible) return;
    let live = true;
    let chain: Promise<unknown> = Promise.resolve();
    const enqueue = (op: () => Promise<unknown>, what: string) => {
      chain = chain.then(op).catch((err: unknown) => console.warn(`[html-preview] ${what}`, err));
    };
    const read = () => (occludedRef.current || !slotRef.current ? null : placementOf(slotRef.current));
    let raf = 0;
    const place = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const placement = read();
        enqueue(() => htmlPreviewPlace(id, placement), 'place');
      });
    };
    placeRef.current = place;

    chain = htmlPreviewOpen(id, document, read()).catch((err: unknown) => {
      console.warn('[html-preview] open', err);
      if (live) onOpenFailedRef.current(err instanceof Error ? err.message : String(err));
    });
    const resize = new ResizeObserver(place);
    if (slotRef.current) resize.observe(slotRef.current);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      live = false;
      placeRef.current = () => {};
      if (raf) cancelAnimationFrame(raf);
      resize.disconnect();
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      enqueue(() => htmlPreviewClose(id), 'close');
    };
  }, [id, document, slotRef, visible]);

  // A menu or dialog opened over the page: hide it so the overlay shows; put it back when it closes.
  useEffect(() => {
    occludedRef.current = occluded;
    placeRef.current();
  }, [occluded]);
}
