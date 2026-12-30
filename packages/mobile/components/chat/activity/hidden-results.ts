import { createContext } from 'react';

/** Undelivered results the person put away, until the chat is left. */
export const HiddenResults = createContext<{
  hidden: ReadonlySet<string>;
  setHidden: React.Dispatch<React.SetStateAction<ReadonlySet<string>>>;
} | null>(null);
