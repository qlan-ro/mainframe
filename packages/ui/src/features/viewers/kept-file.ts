import { createContext } from 'react';

/** Where the copy is that the tab shows, when it stayed with the chat after its worktree was deleted. */
export const KeptFile = createContext<string | undefined>(undefined);
