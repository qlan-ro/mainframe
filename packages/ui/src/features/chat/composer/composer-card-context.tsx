'use client';

/**
 * The composer's card element, for what has to stay inside its edges: a
 * tooltip opened from the toolbar is clamped to the card (C11). The bottom
 * strip, as wide as the card, stands in for it where there is no card.
 */
import { createContext, useContext, type ComponentProps } from 'react';
import { Hint } from '@/components/ui/hint';

const ComposerCardContext = createContext<HTMLElement | null>(null);

export const ComposerCardProvider = ComposerCardContext.Provider;

/** `Hint`, clamped to the composer card's left and right edges. */
export function ComposerHint(props: ComponentProps<typeof Hint>) {
  // The boundary clamps every side, so the card's own top edge would flip the tooltip under its trigger. 200px of
  // slack keeps it above.
  return (
    <Hint side="top" collisionBoundary={useContext(ComposerCardContext)} collisionPadding={{ top: -200 }} {...props} />
  );
}

export const useComposerCard = () => useContext(ComposerCardContext);
