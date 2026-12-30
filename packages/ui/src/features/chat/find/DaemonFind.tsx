import { useContext } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useThreadMessages } from '../view-model/message-data';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { useChatExtras } from '../runtime/chat-extras';
import { indexAtPosition, type createFindStore, FindContext, type FindMatch } from './find-in-chat-store';
import { showAbsorbedMatch } from './absorbed-match';
import {
  drawnMessages,
  matchInSight,
  paintMatches,
  paintDaemonMatch,
  scrollToMatch,
  waitForMessage,
} from './daemon-highlights';
import { useUiPrefs, usesMountedTranscript } from '@/store/ui-prefs';
import { ACTIVITY_JUMP_EVENT } from '@/features/session-panel/activity-source';
import type { HistorySearchResult } from '@qlan-ro/mainframe-types';

export function DaemonFind() {
  const useFind = useContext(FindContext);
  const extras = useChatExtras();
  const chatId = extras?.state.chatId;
  const enabled = extras?.canSearchHistory === true;
  const messages = useThreadMessages();
  const previous = useRef(messages);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const held = previous.current;
    previous.current = messages;
    const prepend =
      messages.length > held.length &&
      held.every((message, index) => messages[messages.length - held.length + index] === message);
    if (!prepend && messages !== held) setRevision((value) => value + 1);
  }, [messages, enabled]);
  useEffect(() => {
    // The plain list has no in-page find to fall back on.
    const unavailable = !enabled && usesMountedTranscript(useUiPrefs.getState());
    useFind.setState({
      daemon: enabled,
      serverTotal: null,
      matches: [],
      activeIndex: 0,
      unseen: false,
      error: unavailable ? 'Update Mainframe on the worker to search here' : null,
    });
    return () => {
      useFind.setState({ daemon: false, serverTotal: null });
    };
  }, [chatId, enabled, useFind]);
  useDaemonSearch(enabled, chatId, revision, messages, extras?.searchHistory);
  useDaemonStep(enabled, chatId, messages, extras?.loadEarlier);
  return null;
}

function chooseMatch(matches: FindMatch[], chatId: string | undefined, previous: FindMatch | undefined): number {
  const held =
    previous &&
    matches.findIndex((match) => match.itemId === previous.itemId && match.occurrence === previous.occurrence);
  if (held !== undefined && held >= 0) return held;
  const drawn = drawnMessages(chatId ?? '');
  const [first] = drawn.values();
  const bottom = first?.closest('[data-mf-chat-thread]')?.getBoundingClientRect().bottom ?? 0;
  for (let i = matches.length - 1; i >= 0; i--) {
    const { messageId } = matches[i]!;
    const element = drawn.get(messageId);
    if (element && element.getBoundingClientRect().top <= bottom) return i;
    // Below the screen: so are the other matches in it.
    drawn.delete(messageId);
  }
  return Math.max(0, matches.length - 1);
}

/** How many matches the search counted in the match's own item. */
function hitsInItem(matches: FindMatch[], match: FindMatch | undefined): number {
  return Math.max(
    0,
    ...matches.filter(({ itemId }) => itemId === match?.itemId).map(({ occurrence }) => (occurrence ?? -1) + 1),
  );
}

function useDaemonSearch(
  enabled: boolean,
  chatId: string | undefined,
  revision: number,
  messages: readonly TranscriptMessage[],
  search: ((query: string) => Promise<HistorySearchResult>) | undefined,
) {
  const useFind = useContext(FindContext);
  const query = useFind((s) => s.query);
  const refresh = useFind((s) => s.refresh);
  const open = useFind((s) => s.isOpen);
  const sequence = useRef(0);
  const appliedQuery = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchRef = useRef(search);
  const messagesRef = useRef(messages);
  useEffect(() => {
    searchRef.current = search;
    messagesRef.current = messages;
  }, [search, messages]);
  useEffect(() => {
    sequence.current++;
    return () => {
      sequence.current++;
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
  }, [query, chatId, enabled, open]);
  useEffect(() => {
    if (!enabled || !open || !searchRef.current || timer.current) return;
    timer.current = setTimeout(async () => {
      const ordinal = ++sequence.current;
      timer.current = null;
      useFind.setState({ loading: true, error: null });
      try {
        const result = await searchRef.current!(query);
        if (ordinal !== sequence.current) return;
        const current = useFind.getState();
        const previous =
          appliedQuery.current === `${chatId}\0${query}` ? current.matches[current.activeIndex] : undefined;
        appliedQuery.current = `${chatId}\0${query}`;
        applySearchResult(useFind, result, chatId, previous, messagesRef.current);
      } catch (error) {
        if (ordinal === sequence.current)
          useFind.setState({
            loading: false,
            error: error instanceof Error ? error.message : 'Search failed',
          });
      }
    }, 80);
  }, [enabled, open, query, chatId, revision, refresh, useFind]);
}

function useDaemonStep(
  enabled: boolean,
  chatId: string | undefined,
  messages: readonly TranscriptMessage[],
  load: ((target?: string) => Promise<boolean>) | undefined,
) {
  const useFind = useContext(FindContext);
  const messagesRef = useRef(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  const { isOpen, query, matches, activeIndex, navigation } = useFind();
  const [paint, setPaint] = useState(0);
  useEffect(() => {
    if (enabled && isOpen && chatId) return paintMatches(chatId, query);
  }, [enabled, isOpen, chatId, query, matches, paint]);
  const lastNavigation = useRef(navigation);
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  }, [load]);
  useEffect(() => {
    if (navigation === lastNavigation.current) return;
    lastNavigation.current = navigation;
    const snapshot = useFind.getState();
    const match = snapshot.matches[snapshot.activeIndex];
    if (!enabled || !isOpen || !chatId || !match) return;
    let cancelled = false;
    void revealMatch(
      useFind,
      chatId,
      match,
      query,
      () => messagesRef.current,
      loadRef.current,
      () => cancelled,
      () => setPaint((value) => value + 1),
    );
    return () => {
      cancelled = true;
    };
  }, [navigation, enabled, chatId, isOpen, query, useFind]);
  useEffect(() => {
    if (!enabled || !isOpen || !chatId) return;
    return paintDaemonMatch(chatId, query, matches[activeIndex]);
  }, [enabled, isOpen, chatId, query, matches, activeIndex, paint]);
}

function applySearchResult(
  useFind: ReturnType<typeof createFindStore>,
  result: HistorySearchResult,
  chatId: string | undefined,
  previous: FindMatch | undefined,
  messages: readonly TranscriptMessage[],
) {
  const { pendingPosition, navigation, query, unseen } = useFind.getState();
  const matches = result.matches.map((match) => ({
    messageId: match.containerId,
    itemId: match.itemId,
    occurrence: match.occurrence,
    role: match.role,
    timestamp: match.timestamp,
    partIndex: 0,
    charStart: -1,
    charEnd: -1,
    snippet: match.snippet,
    snippetAt: match.snippetAt,
  }));
  const restore = pendingPosition !== null && matches.length > 0;
  const activeIndex = restore
    ? indexAtPosition(pendingPosition, result.total, matches.length)
    : chooseMatch(matches, chatId, previous);
  const active = matches[activeIndex];
  const held = previous && active?.itemId === previous.itemId && active?.occurrence === previous.occurrence;
  const outOfSight = !!chatId && !!active && !matchInSight(chatId, query, active, hitsInItem(matches, active));
  useFind.setState({
    matches,
    loaded: messages,
    activeIndex,
    unseen: !restore && (held ? unseen : outOfSight),
    // A restored match may be off screen on the restarted page, so it is stepped to like any other.
    navigation: restore ? navigation + 1 : navigation,
    pendingPosition: null,
    serverTotal: result.total,
    truncated: result.truncated === true,
    loading: false,
  });
}

async function revealMatch(
  useFind: ReturnType<typeof createFindStore>,
  chatId: string,
  match: FindMatch,
  query: string,
  messages: () => readonly TranscriptMessage[],
  load: ((target?: string) => Promise<boolean>) | undefined,
  isCancelled: () => boolean,
  paint: () => void,
) {
  useFind.setState({ loading: true, error: null });
  try {
    if (load && !(await load(match.itemId))) {
      useFind.setState((state) => ({ refresh: state.refresh + 1 }));
      return;
    }
    if (isCancelled()) return;
    const jump = () =>
      window.dispatchEvent(
        new CustomEvent(ACTIVITY_JUMP_EVENT, {
          detail: { chatId, source: { messageId: match.messageId, itemId: match.itemId } },
        }),
      );
    jump();
    // A bot's chat may change to its steps, which draws the message anew.
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const message = await waitForMessage(chatId, match.messageId);
    if (!message || isCancelled()) return;
    // The virtualized list needs a second ask once the row has mounted; the plain list's rows are all real.
    if (!usesMountedTranscript(useUiPrefs.getState())) jump();
    const row = await showAbsorbedMatch(chatId, message, query, messages(), match.itemId);
    if (isCancelled()) return;
    if (row) {
      paint();
      return;
    }
    message.querySelector<HTMLButtonElement>('button[aria-label="Read more"]')?.click();
    requestAnimationFrame(() => {
      if (!isCancelled()) {
        scrollToMatch(message, query, match);
        paint();
      }
    });
  } catch (error) {
    if (!isCancelled()) useFind.setState({ error: error instanceof Error ? error.message : 'Couldn’t show the match' });
  } finally {
    if (!isCancelled()) useFind.setState({ loading: false });
  }
}
