import { createContext } from 'react';

export const NativeSessionNavigation = createContext<((chatId: string) => void) | null>(null);
