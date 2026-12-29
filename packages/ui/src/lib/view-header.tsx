/** The one bar over Tasks, Automations, the advisor and Settings. The shell draws it; a view fills the space after its name. */
import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Null until the bar is on the page. Undefined where there is none, and what a view adds stays in place. */
export const ViewHeaderSlot = createContext<HTMLElement | null | undefined>(undefined);

export function InViewHeader({ children }: { children: ReactNode }) {
  const slot = useContext(ViewHeaderSlot);
  if (slot === undefined) return children;
  return slot && createPortal(children, slot);
}
