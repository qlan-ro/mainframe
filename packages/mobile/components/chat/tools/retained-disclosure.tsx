import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { retainedKey, useDisclosureStore } from '../../../store/disclosure';
import { useChatScopeId } from './chat-scope';

const ItemContext = createContext<string | undefined>(undefined);

/** Names the transcript item (a tool call, say) whose cards below keep their open state in the disclosure store. */
export function RetainScope({ id, children }: { id: string; children: ReactNode }) {
  return <ItemContext.Provider value={id}>{children}</ItemContext.Provider>;
}

type Setter = (next: boolean | ((previous: boolean) => boolean)) => void;

/**
 * `useState` for an open/expanded flag that survives its row unmounting. The list drops rows that scroll
 * far away, and a plain `useState` came back collapsed; this keeps the value in the disclosure store under
 * the chat and the enclosing item. Outside a chat, or with no item to name, it is an ordinary `useState`.
 * `slot` tells apart several flags of one item.
 */
export function useRetainedState(slot: string, initial: boolean, itemId?: string): [boolean, Setter] {
  const chatId = useChatScopeId();
  const scoped = useContext(ItemContext);
  const id = itemId ?? scoped;
  const key = chatId && id ? retainedKey(chatId, id, slot) : undefined;
  const [local, setLocal] = useState(initial);
  const stored = useDisclosureStore((state) => (key ? state.values[key] : undefined));
  const value = key ? (stored ?? initial) : local;
  const set: Setter = useCallback(
    (next) => {
      if (!key) return setLocal(next);
      const current = useDisclosureStore.getState().values[key] ?? initial;
      useDisclosureStore.getState().setValues([key], typeof next === 'function' ? next(current) : next);
    },
    [key, initial],
  );
  return [value, set];
}
