import { createContext, use, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export const TabActionSlot = createContext<HTMLElement | null>(null);

/** Puts a tab's add button on the tab line of Project settings, or in place anywhere else. */
export function TabAction({ children }: { children: ReactNode }) {
  const slot = use(TabActionSlot);
  return slot ? createPortal(children, slot) : children;
}
