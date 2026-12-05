import { create } from 'zustand';
import { getToolResultContent } from '../lib/api';

/** Fetched outputs can be large; the list virtualizes cards away, so keep only the most recent few. */
const MAX_CACHED = 24;

export type ToolResultStatus = 'loading' | 'error';

interface ToolResultsState {
  /** Full outputs fetched on demand, keyed by `toolResultKey`. */
  contents: Record<string, string>;
  status: Record<string, ToolResultStatus>;
  expand: (chatId: string, toolUseId: string) => Promise<void>;
  collapse: (chatId: string, toolUseId: string) => void;
}

export const toolResultKey = (chatId: string, toolUseId: string) => `${chatId}:${toolUseId}`;

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  const { [key]: _removed, ...rest } = record;
  return rest;
}

/**
 * The daemon truncates large tool results; the full text is fetched when the
 * user asks, and kept here (outside the card) so scrolling a card out of the
 * virtualized list and back does not lose it.
 */
export const useToolResultsStore = create<ToolResultsState>((set, get) => ({
  contents: {},
  status: {},
  expand: async (chatId, toolUseId) => {
    const key = toolResultKey(chatId, toolUseId);
    if (get().status[key] === 'loading') return;
    set((state) => ({ status: { ...state.status, [key]: 'loading' } }));
    try {
      const content = await getToolResultContent(chatId, toolUseId);
      set((state) => {
        const contents = { ...without(state.contents, key), [key]: content };
        for (const stale of Object.keys(contents).slice(0, -MAX_CACHED)) delete contents[stale];
        return { contents, status: without(state.status, key) };
      });
    } catch (error) {
      console.warn('[tool-result] full output fetch failed', error);
      set((state) => ({ status: { ...state.status, [key]: 'error' } }));
    }
  },
  collapse: (chatId, toolUseId) => {
    const key = toolResultKey(chatId, toolUseId);
    set((state) => ({ contents: without(state.contents, key), status: without(state.status, key) }));
  },
}));
