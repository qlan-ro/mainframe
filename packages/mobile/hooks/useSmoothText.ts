import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import {
  advanceReveal,
  initialReveal,
  isRevealing,
  reconcileReveal,
  shownText,
  type RevealState,
} from '../lib/smooth-text';

function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled?.().then((enabled) => live && setReduce(enabled));
    const subscription = AccessibilityInfo.addEventListener?.('reduceMotionChanged', setReduce);
    return () => {
      live = false;
      subscription?.remove();
    };
  }, []);
  return reduce;
}

/**
 * `text` revealed progressively while it streams. Complete text shows at once, text that completes while it
 * is still being revealed finishes revealing, and reduced motion shows everything immediately. The frame
 * loop lives here, so only the component using it re-renders per frame.
 */
export function useSmoothText(text: string, running: boolean): string {
  const reduceMotion = useReduceMotion();
  const [state, setState] = useState<RevealState>(() => initialReveal(text, running));
  let current = reconcileReveal(state, text, running);
  if (reduceMotion && isRevealing(current)) current = { text: current.text, shown: current.text.length };
  // Derived during render, so the frame that brings new text already shows the right prefix.
  if (current !== state) setState(current);

  const revealing = isRevealing(current);
  const latest = useRef(current);
  latest.current = current;
  useEffect(() => {
    if (!revealing) return;
    let frame = 0;
    let last: number | undefined;
    const tick = (now: number) => {
      const elapsed = last === undefined ? 16 : now - last;
      last = now;
      const next = advanceReveal(latest.current, elapsed);
      latest.current = next;
      setState(next);
      if (isRevealing(next)) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [revealing]);

  return shownText(current);
}
