import { useEffect } from 'react';
import { focusAround, focusPath, type FocusPath } from './focus-place';

/** Longer than a closing dialog or menu, or a view that opens, takes to place the focus itself. */
const SETTLE_MS = 50;

const isOff = (control: Element) => !control.isConnected || control.matches(':disabled');
const nothingFocused = () => !document.activeElement || document.activeElement === document.body;

/** Follows the control in use and, once it is gone or off, focuses what is around it. */
function createHold() {
  let used: FocusPath = [];
  let place: HTMLElement | undefined;
  let moving = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const follow = (control: Element | null) => {
    used = control ? focusPath(control) : [];
    place = undefined;
  };
  const settle = () => {
    timer = undefined;
    const control = used[0];
    const active = document.activeElement;
    const placed = place !== undefined && active === place;
    if (!control || !(placed || nothingFocused() || active === control)) return;
    if (!isOff(control)) {
      if (active !== control && control instanceof HTMLElement) control.focus({ preventScroll: true });
    } else if (!placed) {
      moving = true;
      place = focusAround(used.slice(1));
      moving = false;
      // The person types there next: the control must not take the focus back.
      if (place?.matches('input, textarea, [contenteditable]')) follow(place);
    }
  };
  return {
    onFocusIn: ({ target }: FocusEvent) => {
      if (!moving && target !== place && target instanceof Element) follow(target);
    },
    // The person left it for the page, or the browser took the focus from a control that is off.
    onFocusOut: ({ target }: FocusEvent) =>
      setTimeout(() => {
        const held = target === used[0] || target === place;
        if (held && target instanceof Element && !isOff(target) && nothingFocused()) follow(null);
      }),
    // WebKit doesn't focus a clicked button.
    onPress: ({ target }: PointerEvent) => {
      const control = target instanceof Element ? target.closest('button, a[href]') : null;
      if (control || nothingFocused()) follow(control);
    },
    onChange: () => {
      if (used[0] && timer === undefined && (place || isOff(used[0]))) timer = setTimeout(settle, SETTLE_MS);
    },
    stop: () => clearTimeout(timer),
  };
}

/** A browser moves the focus to the page when the control in use is removed or disabled. Mounted once, by the app's shell. */
export function useHeldPageFocus(): void {
  useEffect(() => {
    const hold = createHold();
    const observer = new MutationObserver(hold.onChange);
    document.addEventListener('focusin', hold.onFocusIn);
    document.addEventListener('focusout', hold.onFocusOut);
    document.addEventListener('pointerdown', hold.onPress, true);
    observer.observe(document.body, { attributeFilter: ['disabled'], childList: true, subtree: true });
    return () => {
      hold.stop();
      observer.disconnect();
      document.removeEventListener('focusin', hold.onFocusIn);
      document.removeEventListener('focusout', hold.onFocusOut);
      document.removeEventListener('pointerdown', hold.onPress, true);
    };
  }, []);
}
