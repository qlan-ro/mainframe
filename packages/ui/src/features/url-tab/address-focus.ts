import { useEffect, useRef, type RefObject } from 'react';

let pending: string | null = null;

/** Asks for a blank tab's address bar to take the keyboard once the tab shows. A tab shown again takes none. */
export function requestAddressFocus(tabId: string): void {
  pending = tabId;
}

export function useAddressFocus(tabId: string, visible: boolean): RefObject<HTMLInputElement | null> {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!visible || pending !== tabId) return;
    pending = null;
    input.current?.focus();
  }, [tabId, visible]);
  return input;
}
