import { useLayoutEffect, useState, type RefObject } from 'react';

export type Device = 'mobile' | 'desktop';

const PHONE = 390;

/** How wide the page is in phone view, which can be less than a phone in a narrow workspace. */
export function usePhoneWidth(container: RefObject<HTMLElement | null>, device: Device): string | undefined {
  const [width, setWidth] = useState(PHONE);
  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(Math.min(PHONE, element.clientWidth || PHONE)));
    observer.observe(element);
    return () => observer.disconnect();
  }, [container]);
  return device === 'mobile' ? `${width} px wide` : undefined;
}
