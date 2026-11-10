import { createContext } from 'react';

export const ProgressClockContext = createContext<{ messageId: string; target: HTMLDivElement } | null>(null);
