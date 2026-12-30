import { createContext } from 'react';

/** Whether a thread renders in the main chat column, the one the session panel is about. False in side chats. */
export const MainColumnContext = createContext(false);
