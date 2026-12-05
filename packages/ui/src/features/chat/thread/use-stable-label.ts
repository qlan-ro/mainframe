import { useEffect, useState } from 'react';

export interface StableLabel {
  readonly identity: string;
  readonly text: string;
  /** An identity that shows, and gives way, at once: no hold into it or out of it. */
  readonly instant?: string;
}

/**
 * Holds a label for at least a second, so a word that changes faster doesn't flicker. New text under the same identity
 * shows at once, and so does a change into or out of the `instant` identity.
 */
export function useStableLabel(label: StableLabel): string {
  const [displayed, setDisplayed] = useState(() => ({ ...label, changedAt: Date.now() }));
  const instant =
    label.instant !== undefined && (label.identity === label.instant || displayed.identity === label.instant);
  useEffect(() => {
    if (label.identity === displayed.identity) {
      if (label.text !== displayed.text) setDisplayed({ ...label, changedAt: displayed.changedAt });
      return;
    }
    const delay = instant ? 0 : Math.max(0, 1000 - (Date.now() - displayed.changedAt));
    if (delay === 0) {
      setDisplayed({ ...label, changedAt: Date.now() });
      return;
    }
    const timer = setTimeout(() => setDisplayed({ ...label, changedAt: Date.now() }), delay);
    return () => clearTimeout(timer);
  }, [label.identity, label.text, displayed, instant]);
  return label.identity === displayed.identity || instant ? label.text : displayed.text;
}
