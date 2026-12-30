/**
 * The chats of the active worker with something the person has not seen, from what the
 * worker says and what this device has read. `useReadState` writes it.
 */
import { create } from 'zustand';

export const useUnreadStore = create<{ unread: Set<string> }>(() => ({ unread: new Set<string>() }));
