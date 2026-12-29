import { createContext, useContext, type RefObject } from 'react';
export interface TranscriptScrollController {
  viewport?: HTMLDivElement | null;
  viewportElement: RefObject<HTMLDivElement | null>;
  isFollowing: () => boolean;
  isInteracting?: () => boolean;
  beginInteraction: () => () => void;
  /** The plain list's owner (no virtualizer, no row or prepend anchors of Mainframe's own). */
  owned?: boolean;
  shadcn?: boolean;
  /** Called before rows land above the reader, so the owner can record what they read. */
  beforePrepend?: () => void;
  /**
   * Rows landed above the reader and the owner has not put the position back yet: until it has, the position says
   * nothing about where they read (it is still the one from before the rows, so 0 for a reader who was at the top).
   */
  landing?: () => boolean;
  /** Stop following, before the app scrolls away from the tail. */
  leaveTail?: () => void;
  /** While following, move to the tail now (from a layout effect, before paint). */
  followNow?: () => void;
  /** The chat this list belongs to (a jump or Find names a chat; a list answers only its own). */
  chatId?: string;
  /** This list is the one Find searches (the focused main chat), so only it reveals every row for Find. */
  findOwner?: boolean;
  /** Whether rows of the first window are still waiting to mount above the newest ones (tail-first). */
  tailPending?: {
    get: () => boolean;
    subscribe: (listener: () => void) => () => void;
    set: (pending: boolean) => void;
  };
  /** The plain list's owner: the reader is at the tail (following, or at the bottom). Off: they read above it. */
  pinned?: {
    get: () => boolean;
    subscribe: (listener: () => void) => () => void;
  };
}
const Context = createContext<TranscriptScrollController | null>(null);
export const TranscriptScrollProvider = Context.Provider;
export const useTranscriptScroll = () => useContext(Context);
