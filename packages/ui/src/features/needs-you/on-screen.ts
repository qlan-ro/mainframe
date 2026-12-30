/** Whether Home's "Needs you" is on screen. What arrives there needs no toast, which would cover it. */
import { useEffect } from 'react';

let lists = 0;
export const needsYouOnScreen = () => lists > 0;

export function useNeedsYouOnScreen(shown: boolean) {
  useEffect(() => {
    if (!shown) return;
    lists++;
    return () => void lists--;
  }, [shown]);
}
