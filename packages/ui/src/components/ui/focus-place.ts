/** A control, then what is around it, from the inside out. */
export type FocusPath = readonly Element[];

const byId = (id: string | null) => (id ? document.getElementById(id) : null);

/** A menu item gives way to its menu's button, which outlives it. */
export function focusPath(control: Element | null): FocusPath {
  for (let menu = control?.closest('[role=menu]'); menu; menu = control?.closest('[role=menu]')) {
    control = byId(menu.getAttribute('aria-labelledby'));
  }
  const path: Element[] = [];
  for (let at = control; at && at !== document.body; at = at.parentElement) path.push(at);
  return path;
}

export function tabOf(panel: Element): HTMLElement | null {
  return panel.matches('[role=tabpanel]') ? byId(panel.getAttribute('aria-labelledby')) : null;
}

function takeFocus(element: HTMLElement): boolean {
  element.focus({ preventScroll: true });
  if (document.activeElement === element) return true;
  if (element.matches(':disabled') || element.hasAttribute('tabindex')) return false;
  element.tabIndex = -1;
  element.dataset.noring = '';
  const restore = () => {
    element.removeAttribute('tabindex');
    delete element.dataset.noring;
  };
  element.focus({ preventScroll: true });
  if (document.activeElement !== element) {
    restore();
    return false;
  }
  element.addEventListener('blur', restore, { once: true });
  return true;
}

/**
 * Focuses the closest part of the page still around a control, so Tab goes on from there.
 * A part can name a better place in itself with a selector in `data-focus-home`.
 */
export function focusAround(path: FocusPath): HTMLElement | undefined {
  for (const element of path) {
    if (!(element instanceof HTMLElement) || !element.isConnected) continue;
    const home = element.dataset.focusHome;
    const inside = home ? element.querySelector<HTMLElement>(home) : null;
    if (inside && takeFocus(inside)) return inside;
    if (takeFocus(element)) return element;
  }
  return undefined;
}
