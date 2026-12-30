import { useCallback, useEffect, useRef, useState } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { useIsFocused } from 'expo-router';
import { create } from 'zustand';

export type TabKey = 'sessions' | 'projects' | 'settings';

interface TabScroll {
  /** The page on screen moved down: its tabs are one button. */
  folded: boolean;
  toTop: Partial<Record<TabKey, () => void>>;
}

export const useTabScroll = create<TabScroll>(() => ({ folded: false, toTop: {} }));

export const unfoldTabs = () => useTabScroll.setState({ folded: false });

/** Past this the page counts as scrolled down. */
const TOP = 24;
/** A finger's rest moves a list a little; only more than this is a direction. */
const STEP = 12;

/** Follows the main list of a tab: its title gets small and the tabs fold on the way down. */
export function useTabPage(tab: TabKey, scrollToTop: () => void) {
  const focused = useIsFocused();
  const [compact, setCompact] = useState(false);
  const turn = useRef(0);
  const top = useRef(scrollToTop);
  useEffect(() => {
    top.current = scrollToTop;
  });
  useEffect(() => {
    if (!focused) return;
    unfoldTabs();
    useTabScroll.setState(({ toTop }) => ({ toTop: { ...toTop, [tab]: () => top.current() } }));
  }, [focused, tab]);

  const onScroll = useCallback(({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
    const y = Math.max(0, contentOffset.y);
    // Past the end a list springs back up, which is nobody's scroll.
    const end = contentSize.height - layoutMeasurement.height;
    setCompact((was) => (was ? y > 4 : y > TOP));
    if (y <= TOP) {
      turn.current = y;
      return unfoldTabs();
    }
    if (y > end) return;
    const { folded } = useTabScroll.getState();
    if (folded ? y > turn.current : y < turn.current) turn.current = y;
    else if (Math.abs(y - turn.current) > STEP) {
      turn.current = y;
      useTabScroll.setState({ folded: !folded });
    }
  }, []);
  /** For a list that was replaced: the new one stands at its top and reports no scroll. */
  const reset = useCallback(() => {
    turn.current = 0;
    setCompact(false);
    unfoldTabs();
  }, []);
  return { compact, reset, scroll: { onScroll, scrollEventThrottle: 16 } };
}
