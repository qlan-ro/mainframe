/** Keys pasted into a message and held back from it. In memory only, so no draft and no log ever has one. */
import { create } from 'zustand';

export interface HeldKey {
  /** The paste as it would have gone in. */
  text: string;
  /** The request that saves it as a credential, once asked. */
  requestId?: string;
}

export const useHeldKeys = create<{ byThread: Record<string, HeldKey> }>(() => ({ byThread: {} }));

export const holdKey = (threadId: string, key: HeldKey) =>
  useHeldKeys.setState(({ byThread }) => ({ byThread: { ...byThread, [threadId]: key } }));

export const letGoOfKey = (threadId: string) =>
  useHeldKeys.setState(({ byThread: { [threadId]: _gone, ...byThread } }) => ({ byThread }));
