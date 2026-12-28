import { Activity, useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { PutAwayContext, startVisit, VisitContext } from '@/lib/ui/put-away';
import { cn } from '@/lib/utils';
import { composerHasKeyboard } from '@/features/chat/composer/focus-composer';
import { ChatScope } from './chat-scope';
import { useKeptChats } from './use-kept-chats';

/**
 * `Activity` stops a hidden chat's effects, which is wanted, and sets `display: none` on it, which is not: the engine
 * then drops its layout and builds it again on return, 30 ms for a long chat. The frame hides it with a style that
 * keeps the layout, so the element does not take React's.
 */
function keepLayout(element: HTMLElement | null) {
  if (element) Object.defineProperty(element, 'style', { configurable: true, value: { setProperty() {} } });
}

interface ViewProps {
  id: string;
  active: boolean;
  /** Whether the chat's message box takes the keyboard when it comes on screen. */
  takesKeyboard: boolean;
  drop: (id: string) => void;
  children: ReactNode;
}

function KeptChat({ id, active, takesKeyboard, drop, children }: ViewProps) {
  const frame = useRef<HTMLDivElement>(null);
  const [stay, setStay] = useState(() => ({ active, visit: startVisit(0, !takesKeyboard) }));
  if (stay.active !== active)
    setStay({ active, visit: active ? startVisit(stay.visit.count + 1, !takesKeyboard) : stay.visit });
  const putAway = useCallback(() => drop(id), [drop, id]);
  useLayoutEffect(() => {
    const at = document.activeElement;
    if (!active && at instanceof HTMLElement && frame.current?.contains(at)) at.blur();
  }, [active]);
  return (
    <div
      ref={frame}
      data-kept-chat={active ? 'open' : 'hidden'}
      className={cn(
        'absolute inset-0 flex flex-col',
        !active && '-z-10 [content-visibility:hidden] not-supports-[content-visibility:hidden]:invisible',
      )}
    >
      <Activity mode={active ? 'visible' : 'hidden'}>
        <div ref={keepLayout} className="flex min-h-0 flex-1 flex-col">
          <PutAwayContext.Provider value={putAway}>
            <VisitContext.Provider value={active ? stay.visit : null}>
              <ChatScope id={id}>{children}</ChatScope>
            </VisitContext.Provider>
          </PutAwayContext.Provider>
        </div>
      </Activity>
    </div>
  );
}

/**
 * Draws the open chat, and keeps the last ones built so that going back to one is quick. A kept chat stays in the
 * page with its rows laid out, but React has stopped its effects, its message box is gone, and nothing can see,
 * reach or focus it: to the rest of the app it is closed.
 */
export function KeptChats({ open, children }: { open: string | null; children: ReactNode }) {
  const { chats, drop } = useKeptChats(open);
  // The keyboard moves to the next chat's message box only from the last one's, or when no chat was on screen.
  const [shown, setShown] = useState({ open, takesKeyboard: true });
  if (shown.open !== open) setShown({ open, takesKeyboard: shown.open === null || composerHasKeyboard() });
  // A fixed order, so React never moves a chat's element: that would lose its scroll position.
  return [...chats].sort().map((id) => (
    <KeptChat key={id} id={id} active={id === open} takesKeyboard={shown.takesKeyboard} drop={drop}>
      {children}
    </KeptChat>
  ));
}
