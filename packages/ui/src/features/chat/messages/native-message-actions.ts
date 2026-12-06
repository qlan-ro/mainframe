import { createContext } from 'react';

export const NativeMessageActions = createContext<
  ((message: { text: string; markdown: string; bookmark?: { label: string; toggle: () => void } }) => void) | null
>(null);
