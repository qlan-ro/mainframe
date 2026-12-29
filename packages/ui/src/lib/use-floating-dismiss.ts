import { useEffect, type RefObject } from 'react';

/** Portals (a dialog's backdrop too) and scrollbar thumbs render outside the panel; a press in one is not outside it. */
const INSIDE =
  '[data-radix-popper-content-wrapper],[role="menu"],[role="dialog"],[data-slot="dialog-overlay"],.mf-scrollbar';
const OPEN_DIALOG = '[role="dialog"][data-state="open"],[role="alertdialog"][data-state="open"]';

interface Floating {
  /** The panel that slid over the page. */
  ref: RefObject<HTMLElement | null>;
  floating: boolean;
  /** Selects the button that opens it, which gets the focus back. */
  toggle: string;
  dismiss: () => void;
}

/** A panel that slid over the page leaves on Escape and on a press outside it. `dismiss` must keep its identity. */
export function useFloatingDismiss({ ref, floating, toggle, dismiss }: Floating) {
  useEffect(() => {
    if (!floating) return;
    const focusToggle = () => document.querySelector<HTMLElement>(toggle)?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector(OPEN_DIALOG)) return;
      dismiss();
      focusToggle();
    };
    const onPointerDown = ({ target }: PointerEvent) => {
      if (!(target instanceof Element) || ref.current?.contains(target) || target.closest(`${INSIDE},${toggle}`))
        return;
      dismiss();
      // Where the press lands on something focusable, that keeps the focus.
      setTimeout(() => {
        if (!document.activeElement || document.activeElement === document.body) focusToggle();
      });
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [ref, floating, toggle, dismiss]);
}
