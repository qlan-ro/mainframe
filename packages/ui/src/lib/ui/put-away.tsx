import { createContext, useContext, useLayoutEffect } from 'react';

/** One stay of a chat on screen. A new one each time the chat comes back. */
export interface Visit {
  count: number;
  /** Whether a message box that mounts now leaves the keyboard where it is, as switching chats does. */
  leavesKeyboard: () => boolean;
  /** The visit has its message box. One that mounts later takes the keyboard. */
  composerCame: () => void;
}

export function startVisit(count: number, leavesKeyboard: boolean): Visit {
  let leaves = leavesKeyboard;
  return {
    count,
    leavesKeyboard: () => leaves,
    composerCame: () => {
      leaves = false;
    },
  };
}

/** The current stay of the chat around a component; null while the chat is kept out of sight. */
export const VisitContext = createContext<Visit | null>(startVisit(0, false));

/** Tells the chat around a component not to stay ready once it leaves the screen. */
export const PutAwayContext = createContext<(() => void) | null>(null);

/** For what must be gone when its chat comes back, such as an open menu. */
export function ClosesWithChat() {
  const putAway = useContext(PutAwayContext);
  useLayoutEffect(() => (putAway ? () => putAway() : undefined), [putAway]);
  return null;
}
