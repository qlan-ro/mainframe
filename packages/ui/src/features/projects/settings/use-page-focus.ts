import { useEffect, useRef, useState } from 'react';

/** Moves the focus into the page, unless a part of it took it already, and gives it back on close. */
export function usePageFocus() {
  const [opener] = useState(() => document.activeElement);
  const page = useRef<HTMLElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!page.current?.contains(document.activeElement)) back.current?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, [opener]);
  return { page, back };
}
