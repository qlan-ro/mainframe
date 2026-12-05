import { create } from 'zustand';

/**
 * Open/closed state that must outlive the component showing it, for this app session only (a restart,
 * leaving the chat and switching server all reset it).
 *
 * The transcript list unmounts rows that scroll far away, so a card, subagent, "show all" or pill that held
 * its state in `useState` came back collapsed. State kept here is keyed by chat and item, so the same row
 * comes back as the reader left it. A Compact row's choice belongs to the calls it shows, not to the row:
 * a run that merges, splits or gains an older page in front keeps what was opened, and a merged row is open
 * when any member was.
 *
 * Bounded: past `MAX_ENTRIES` the oldest choices are forgotten, and a forgotten row simply starts at its
 * default again.
 */
export type TurnChoice = 'open' | 'closed';

export const MAX_ENTRIES = 500;

interface DisclosureState {
  /** Booleans by `retainedKey` / `disclosureKey`, oldest first. */
  values: Record<string, boolean>;
  turns: Record<string, TurnChoice>;
  /** Turns whose provider metadata proved unreliable: they stay open for good. */
  invalid: Record<string, true>;
  setValues: (keys: readonly string[], value: boolean) => void;
  setTurn: (key: string, choice: TurnChoice) => void;
  invalidate: (keys: readonly string[]) => void;
  /** Forget everything held for one chat (leaving it). */
  clearChat: (chatId: string) => void;
  /** Forget everything (switching server). */
  reset: () => void;
}

const SEPARATOR = '|';
const forChat = (chatId: string) => `${chatId}${SEPARATOR}`;

/** Keeps the newest `MAX_ENTRIES` keys of a record. */
function bounded<T>(record: Record<string, T>): Record<string, T> {
  const keys = Object.keys(record);
  if (keys.length <= MAX_ENTRIES) return record;
  return Object.fromEntries(keys.slice(keys.length - MAX_ENTRIES).map((key) => [key, record[key]!]));
}

function withoutChat<T>(record: Record<string, T>, chatId: string): Record<string, T> {
  const prefix = forChat(chatId);
  return Object.fromEntries(Object.entries(record).filter(([key]) => !key.startsWith(prefix)));
}

export const useDisclosureStore = create<DisclosureState>((set) => ({
  values: {},
  turns: {},
  invalid: {},
  setValues: (keys, value) =>
    set((state) => {
      if (keys.every((key) => state.values[key] === value)) return state;
      const values = { ...state.values };
      for (const key of keys) {
        // Re-inserting moves a key to the newest end.
        delete values[key];
        values[key] = value;
      }
      return { values: bounded(values) };
    }),
  setTurn: (key, choice) =>
    set((state) => (state.turns[key] === choice ? state : { turns: bounded({ ...state.turns, [key]: choice }) })),
  invalidate: (keys) =>
    set((state) => {
      const fresh = keys.filter((key) => !state.invalid[key]);
      if (!fresh.length) return state;
      return {
        invalid: bounded({ ...state.invalid, ...Object.fromEntries(fresh.map((key) => [key, true as const])) }),
      };
    }),
  clearChat: (chatId) =>
    set((state) => ({
      values: withoutChat(state.values, chatId),
      turns: withoutChat(state.turns, chatId),
      invalid: withoutChat(state.invalid, chatId),
    })),
  reset: () => set({ values: {}, turns: {}, invalid: {} }),
}));

/** Any member open means the row is open. */
export function anyOpen(values: Readonly<Record<string, boolean>>, keys: readonly string[]): boolean {
  return keys.some((key) => values[key] === true);
}

/** Key of a Compact row: chat, enclosing subagents, message, call. */
export function disclosureKey(root: string, ancestors: readonly string[], message: string, call: string): string {
  return `${forChat(root)}${JSON.stringify([ancestors, message, call])}`;
}

/** Key of a card's own state: chat, item (tool call, message or segment) and which state of it. */
export function retainedKey(chatId: string, itemId: string, slot: string): string {
  return `${forChat(chatId)}${JSON.stringify(['retained', itemId, slot])}`;
}
