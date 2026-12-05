import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DisplayMessage, HistoryMatch } from '@qlan-ro/mainframe-types';
import { getChatSession } from '../lib/acp/sessions';

/** Typing re-runs the search after this pause; a streaming tail refreshes the count at most once per pause. */
export const FIND_DEBOUNCE_MS = 250;

export interface ChatFind {
  isOpen: boolean;
  query: string;
  searching: boolean;
  /** The last search or the load of a match failed. */
  failed: boolean;
  /** A match above the loaded history is being loaded. */
  opening: boolean;
  /** Occurrences in the whole chat; may exceed `matches` when the daemon capped the list. */
  total: number;
  truncated: boolean;
  /** 1-based number of the active match among `total`, or 0 without one. */
  position: number;
  jumpTo: { id: string; itemId: string; seq: number } | undefined;
  highlightId: string | undefined;
  /** The item the active match is in, so the view can mark and centre it within a turn of many items. */
  highlightItemId: string | undefined;
  open: () => void;
  close: () => void;
  setQuery: (query: string) => void;
  /** Step to the next (newer) match, wrapping to the oldest. */
  next: () => void;
  /** Step to the previous (older) match, wrapping to the newest. */
  previous: () => void;
}

const matchKey = (match: HistoryMatch) => `${match.itemId}:${match.occurrence}`;

/** Changes when the newest message grows or a new one arrives — not when an older page lands. */
function tailSignature(messages: DisplayMessage[]): string {
  const last = messages.at(-1);
  if (!last) return '';
  const length = last.content.reduce((sum, block) => sum + ('text' in block ? block.text.length : 1), 0);
  return `${last.id}:${last.content.length}:${length}`;
}

/**
 * Whole-chat find. The daemon searches the full transcript (`history_search`),
 * so the count is exact whether or not older pages are loaded; stepping to a
 * match above the loaded history first loads everything down to it in one
 * request. Typing never loads history, and an answer to a superseded query is
 * discarded.
 */
export function useChatFind(
  chatId: string,
  messages: DisplayMessage[],
  loadOlder: (untilItemId?: string) => Promise<boolean>,
): ChatFind {
  const [isOpen, setOpen] = useState(false);
  const [query, setQueryState] = useState('');
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  const [opening, setOpening] = useState(false);
  const [total, setTotal] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [matches, setMatches] = useState<HistoryMatch[]>([]);
  const [index, setIndex] = useState(-1);
  const [jumpTo, setJumpTo] = useState<{ id: string; itemId: string; seq: number } | undefined>();
  const [highlightId, setHighlightId] = useState<string | undefined>();
  const [highlightItemId, setHighlightItemId] = useState<string | undefined>();

  const ordinal = useRef(0);
  const activation = useRef(0);
  const jumps = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(new Set<string>());
  held.current = new Set(messages.map((message) => message.id));
  const state = useRef({ matches, index, query });
  state.current = { matches, index, query };

  const clearTimer = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  // A turn can be shown while its earlier items are not loaded yet, so a match counts as present only when
  // its item is held too.
  const isLoaded = useCallback(
    (match: HistoryMatch) =>
      held.current.has(match.containerId) && getChatSession(chatId).holdsHistoryItem(match.itemId),
    [chatId],
  );

  // `loaded` trusts a successful load-through: the render that holds the page may not have run yet.
  const show = useCallback(
    (match: HistoryMatch | undefined, scroll: boolean, loaded = false) => {
      const present = match !== undefined && (loaded || isLoaded(match));
      setHighlightId(present ? match.containerId : undefined);
      setHighlightItemId(present ? match.itemId : undefined);
      if (present && scroll) {
        jumps.current += 1;
        setJumpTo({ id: match.containerId, itemId: match.itemId, seq: jumps.current });
      }
    },
    [isLoaded],
  );

  const activate = useCallback(
    async (list: HistoryMatch[], target: number) => {
      const match = list[target];
      const mine = ++activation.current;
      setIndex(target);
      setFailed(false);
      if (!match || isLoaded(match)) {
        setOpening(false);
        show(match, true);
        return;
      }
      setOpening(true);
      let loaded = false;
      try {
        loaded = await loadOlder(match.itemId);
      } catch {
        loaded = false;
      }
      if (mine !== activation.current) return;
      setOpening(false);
      if (!loaded) {
        // The match is gone (or the request failed): say so, and refresh the list the daemon now has.
        setFailed(true);
        void runRef.current(state.current.query, undefined, true);
        return;
      }
      show(match, true, true);
    },
    [isLoaded, loadOlder, show],
  );

  const runRef = useRef<(text: string, keep: string | undefined, keepFailure?: boolean) => Promise<void>>(
    async () => {},
  );
  const run = useCallback(
    async (text: string, keep: string | undefined, keepFailure = false) => {
      const mine = ++ordinal.current;
      setSearching(true);
      if (!keepFailure) setFailed(false);
      try {
        const result = await getChatSession(chatId).searchHistory(text);
        if (mine !== ordinal.current) return;
        const kept = keep === undefined ? -1 : result.matches.findIndex((match) => matchKey(match) === keep);
        const target = kept >= 0 ? kept : result.matches.length - 1;
        setMatches(result.matches);
        setTotal(result.total);
        setTruncated(result.truncated === true);
        setIndex(target);
        if (kept < 0) {
          // A new active match supersedes a load-through still in flight; a refresh keeps it.
          setOpening(false);
          activation.current += 1;
        }
        show(result.matches[target], kept < 0 && !keepFailure);
      } catch {
        if (mine === ordinal.current) setFailed(true);
      } finally {
        if (mine === ordinal.current) setSearching(false);
      }
    },
    [chatId, show],
  );

  runRef.current = run;

  const reset = useCallback(() => {
    ordinal.current += 1;
    activation.current += 1;
    clearTimer();
    setSearching(false);
    setFailed(false);
    setOpening(false);
    setTotal(0);
    setTruncated(false);
    setMatches([]);
    setIndex(-1);
    setJumpTo(undefined);
    setHighlightId(undefined);
    setHighlightItemId(undefined);
  }, [clearTimer]);

  const setQuery = useCallback(
    (text: string) => {
      setQueryState(text);
      clearTimer();
      if (text.trim() === '') {
        reset();
        return;
      }
      ordinal.current += 1;
      timer.current = setTimeout(() => {
        timer.current = null;
        void run(text, undefined);
      }, FIND_DEBOUNCE_MS);
    },
    [clearTimer, reset, run],
  );

  const open = useCallback(() => setOpen(true), []);

  const close = useCallback(() => {
    setOpen(false);
    setQueryState('');
    reset();
  }, [reset]);

  const step = useCallback(
    (delta: 1 | -1) => {
      const { matches: list, index: current } = state.current;
      if (list.length === 0) return;
      const target = current < 0 ? list.length - 1 : (current + delta + list.length) % list.length;
      void activate(list, target);
    },
    [activate],
  );

  // A streaming turn changes the chat while find is open: refresh the count once per pause, keeping
  // the active occurrence. An older page landing changes the head, not the tail, so it never re-searches.
  const tail = useMemo(() => tailSignature(messages), [messages]);
  const seenTail = useRef(tail);
  useEffect(() => {
    if (tail === seenTail.current) return;
    seenTail.current = tail;
    const { query: text, matches: list, index: current } = state.current;
    if (!isOpen || text.trim() === '') return;
    clearTimer();
    const keep = list[current] ? matchKey(list[current]) : undefined;
    timer.current = setTimeout(() => {
      timer.current = null;
      void run(text, keep);
    }, FIND_DEBOUNCE_MS);
  }, [tail, isOpen, clearTimer, run]);

  useEffect(() => clearTimer, [clearTimer]);

  const position = index >= 0 ? total - matches.length + index + 1 : 0;
  return {
    isOpen,
    query,
    searching,
    failed,
    opening,
    total,
    truncated,
    position,
    jumpTo,
    highlightId,
    highlightItemId,
    open,
    close,
    setQuery,
    next: () => step(1),
    previous: () => step(-1),
  };
}
