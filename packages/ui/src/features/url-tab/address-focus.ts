import { useEffect, useRef, type RefObject } from 'react';
import { useLayoutStore, type LayoutStore } from '@/store/layout';

let pending: { tabId: string; drop: () => void } | null = null;

const inFront = ({ activeSessionId, run }: LayoutStore) =>
  [activeSessionId, ...(run?.panes.map((pane) => pane.active) ?? [])].join();

/**
 * Asks for a blank tab's address bar to take the keyboard once the tab shows.
 * Picking another tab or session first drops it: coming back takes no focus.
 */
export function requestAddressFocus(tabId: string): void {
  pending?.drop();
  const asked = inFront(useLayoutStore.getState());
  const unsubscribe = useLayoutStore.subscribe((state) => {
    if (inFront(state) !== asked) drop();
  });
  const drop = () => {
    unsubscribe();
    pending = null;
  };
  pending = { tabId, drop };
}

export function useAddressFocus(tabId: string, visible: boolean): RefObject<HTMLInputElement | null> {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!visible || pending?.tabId !== tabId) return;
    pending.drop();
    input.current?.focus();
  }, [tabId, visible]);
  return input;
}
