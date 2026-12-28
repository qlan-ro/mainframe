import { useEffect, useRef } from 'react';

/**
 * Takes Escape while `active`, before the dialog around it closes. Radix listens on `document` in the capture phase,
 * so this listener has to as well, and it is registered first because a child mounts before its dialog.
 */
export function useEscapeFirst(active: boolean, run: () => void) {
  const latest = useRef({ active, run });
  latest.current = { active, run };
  useEffect(() => {
    function onEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || !latest.current.active) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      latest.current.run();
    }
    document.addEventListener('keydown', onEscape, { capture: true });
    return () => document.removeEventListener('keydown', onEscape, { capture: true });
  }, []);
}
