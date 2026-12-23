import { useState } from 'react';

/** The control in use now. A menu item gives way to its menu's button, which outlives it. */
function opener() {
  const active = document.activeElement;
  const button = active?.closest('[role=menu]')?.getAttribute('aria-labelledby');
  return button ? document.getElementById(button) : active;
}

/** For a dialog without a trigger of its own: `onCloseAutoFocus` that returns to what opened it. */
export function useFocusBack() {
  const [from] = useState(opener);
  return (event: Event) => {
    const target = from?.isConnected ? from : document.querySelector('[role=tab][aria-selected=true]');
    if (!(target instanceof HTMLElement)) return;
    event.preventDefault();
    target.focus();
  };
}
