import { useEffect, useState } from 'react';
import type { RefObject } from 'react';

/**
 * Selectors for DOM overlays that float above page content. A native child
 * WebView composites ABOVE all DOM, so any of these that overlaps the preview
 * region would be occluded by the webview — the caller hides the webview while
 * occluded so the overlay shows (z-index can't reach across the native layer).
 *
 * Covers Radix poppers (popover / dropdown / select / tooltip / context menu /
 * hover card), dialogs/command palettes, and by name the other parts of the app that lie over a page.
 */
export const OVERLAY_SELECTOR = [
  '[data-radix-popper-content-wrapper]',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[data-slot="dialog-overlay"]',
  '[data-slot="alert-dialog-overlay"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[data-page-cover]',
  '[data-testid="content-card-boot-cover"]',
  '[data-testid="right-column"][data-mode="overlay"]',
  '[data-testid="chat-scroll-to-bottom"]',
  '[data-sonner-toast]',
].join(',');

function intersects(a: DOMRect, b: DOMRect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

export function previewIsOccluded(anchor: DOMRect): boolean {
  if (anchor.width <= 0 || anchor.height <= 0) return false;
  for (const el of document.querySelectorAll(OVERLAY_SELECTOR)) {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0 || !intersects(rect, anchor)) continue;
    const style = getComputedStyle(el);
    // A window that fades in is at opacity 0 on its first frame, and nothing calls for a second check.
    const fading = (el.getAnimations?.() ?? []).length > 0;
    if (style.visibility === 'visible' && (style.opacity !== '0' || fading)) return true;
  }
  return false;
}

/**
 * Returns `true` while any open DOM overlay visually overlaps the `anchor` rect.
 * Watches the DOM (overlay mount/unmount + state) and re-checks on scroll/resize,
 * coalesced via rAF. Only runs when `enabled` (i.e. the webview is actually shown).
 */
export function usePreviewOcclusion(anchorRef: RefObject<HTMLElement | null>, enabled: boolean): boolean {
  const [occluded, setOccluded] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setOccluded(false);
      return;
    }
    let raf = 0;
    const check = () => {
      raf = 0;
      const anchor = anchorRef.current?.getBoundingClientRect();
      setOccluded(anchor ? previewIsOccluded(anchor) : false);
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(check);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-state', 'style'],
    });
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    check();
    return () => {
      observer.disconnect();
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
    };
  }, [anchorRef, enabled]);

  return occluded;
}
