/** The request card of a bot's chat scrolls with the messages, so the chat says when it is out of view. */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

/** Less of the card than this in view doesn't count: the edge fade covers most of it. */
const SEEN_PX = 48;

interface WaitingCard {
  card: HTMLElement | null;
  setCard: (card: HTMLElement | null) => void;
}

const Card = createContext<WaitingCard | null>(null);

export function WaitingCardProvider({ children }: { children: ReactNode }) {
  const [card, setCard] = useState<HTMLElement | null>(null);
  const value = useMemo(() => ({ card, setCard }), [card]);
  return <Card.Provider value={value}>{children}</Card.Provider>;
}

/** The ref of the card that waits. */
export const useWaitingCardRef = () => useContext(Card)?.setCard;

/** The transcript whose waiting card is out of view. */
export function useWaitingOutOfView(footerHeight: number): HTMLElement | null {
  const card = useContext(Card)?.card ?? null;
  const [hidden, setHidden] = useState<HTMLElement | null>(null);
  const viewport = card?.closest<HTMLElement>('[data-mf-chat-thread]') ?? null;
  useEffect(() => {
    if (!card || !viewport || typeof IntersectionObserver === 'undefined') return;
    const covered = viewport.querySelector('[data-chat-footer]') ? footerHeight : 0;
    const observer = new IntersectionObserver(
      (entries) => setHidden(entries[entries.length - 1]!.isIntersecting ? null : card),
      { root: viewport, rootMargin: `0px 0px -${covered + SEEN_PX}px` },
    );
    observer.observe(card);
    return () => observer.disconnect();
  }, [card, viewport, footerHeight]);
  return card && hidden === card ? viewport : null;
}
