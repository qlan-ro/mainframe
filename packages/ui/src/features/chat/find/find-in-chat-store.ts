import { create } from 'zustand';

export interface FindMatch {
  messageId: string;
  partIndex: number;
  charStart: number;
  charEnd: number;
  itemId?: string;
  occurrence?: number;
}

export interface FindInChatState {
  serverTotal: number | null;
  truncated: boolean;
  loading: boolean;
  error: string | null;
  navigation: number;
  refresh: number;
  daemon: boolean;
  isOpen: boolean;
  query: string;
  /** All matches in message order. */
  matches: FindMatch[];
  /** Index into matches[] of the currently focused match. */
  activeIndex: number;
  /** The 1-based position a replayed query lands on once its search answers. */
  pendingPosition: number | null;

  open: () => void;
  close: () => void;
  setQuery: (q: string) => void;
  /** Opens find on a query given back to a restarted page, to land on the match it last showed. */
  replay: (query: string, position: number) => void;
  setMatches: (matches: FindMatch[]) => void;
  setActiveIndex: (index: number) => void;
  next: () => void;
  prev: () => void;
}

/** The 1-based position of the active match and the match count, counting matches beyond the stepped window. */
export function findPosition({
  serverTotal,
  matches,
  activeIndex,
}: Pick<FindInChatState, 'serverTotal' | 'matches' | 'activeIndex'>) {
  const total = serverTotal ?? matches.length;
  const current = matches.length > 0 ? activeIndex + 1 + Math.max(0, total - matches.length) : 0;
  return { current, total };
}

/** The index in the stepped window for a 1-based position, clamped to the matches that remain. */
export function indexAtPosition(position: number, total: number, count: number) {
  const before = Math.max(0, total - count);
  return Math.min(count - 1, Math.max(0, Math.min(position, total) - 1 - before));
}

function retainActiveMatch(state: FindInChatState, matches: FindMatch[]) {
  const active = state.matches[state.activeIndex];
  const index = active
    ? matches.findIndex(
        (match) =>
          match.messageId === active.messageId &&
          match.partIndex === active.partIndex &&
          match.charStart === active.charStart &&
          match.charEnd === active.charEnd,
      )
    : -1;
  return { matches, activeIndex: Math.max(0, index) };
}

export const useFindInChatStore = create<FindInChatState>((set, get) => ({
  serverTotal: null,
  truncated: false,
  loading: false,
  error: null,
  navigation: 0,
  refresh: 0,
  daemon: false,
  isOpen: false,
  query: '',
  matches: [],
  activeIndex: 0,
  pendingPosition: null,

  open: () => set({ isOpen: true }),
  close: () =>
    set({
      isOpen: false,
      query: '',
      matches: [],
      activeIndex: 0,
      serverTotal: null,
      truncated: false,
      loading: false,
      error: null,
      pendingPosition: null,
    }),
  setQuery: (query) =>
    set({ query, activeIndex: 0, matches: [], serverTotal: null, truncated: false, pendingPosition: null }),
  replay: (query, position) => {
    if (get().query !== query) get().setQuery(query);
    set({ isOpen: true, pendingPosition: position });
  },
  setMatches: (matches) => set((state) => retainActiveMatch(state, matches)),
  setActiveIndex: (activeIndex) => set({ activeIndex }),

  next: () => {
    const { matches, activeIndex } = get();
    if (matches.length === 0) return;
    set({
      activeIndex: (activeIndex + 1) % matches.length,
      navigation: get().navigation + 1,
      pendingPosition: null,
    });
  },

  prev: () => {
    const { matches, activeIndex } = get();
    if (matches.length === 0) return;
    set({
      activeIndex: (activeIndex - 1 + matches.length) % matches.length,
      navigation: get().navigation + 1,
      pendingPosition: null,
    });
  },
}));
