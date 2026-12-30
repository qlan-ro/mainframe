import { useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard } from 'react-native';
import { FIND_QUERY_MAX_LENGTH } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { useComposerQuoteStore } from '../../../store/composer-quote';
import type { useTranscriptHost } from './TranscriptHost';

/** The native find bar's state for one chat screen; the shared transcript page does the searching. */
export function useChatFind(chatId: string, focused: boolean, find: ReturnType<typeof useTranscriptHost>['find']) {
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const { command } = find;
  const state = find.state?.chatId === chatId ? find.state : null;
  const search = useCallback(
    (value: string) => {
      const next = value.slice(0, FIND_QUERY_MAX_LENGTH);
      setQuery(next);
      command(chatId, 'query', next);
    },
    [chatId, command],
  );
  const open = useCallback(() => {
    setSearching(true);
    search(query);
  }, [search, query]);
  const stepAside = useCallback(() => {
    Keyboard.dismiss();
    setSearching(false);
    command(chatId, 'close');
  }, [chatId, command]);
  const close = useCallback(() => {
    stepAside();
    setQuery('');
  }, [stepAside]);

  // A quote goes to the message box, so Find makes room for it and keeps its word for the next time.
  useEffect(() => {
    if (!searching || !focused) return;
    return useComposerQuoteStore.subscribe(({ quote }) => {
      if (quote !== null) stepAside();
    });
  }, [searching, focused, stepAside]);

  const listing = searching && state?.listing === true;
  const listed = useRef(false);
  useEffect(() => {
    if (listed.current && !listing) Keyboard.dismiss();
    listed.current = listing;
  }, [listing]);

  // The match the page last settled on for this query, given back with it when the page loses find.
  const settled = state?.open && !state.loading && state.query === query ? state.current : null;
  const latest = useRef({ searching, query, current: 0 });
  useEffect(() => {
    const kept = latest.current.query === query ? latest.current.current : 0;
    latest.current = { searching, query, current: settled ?? kept };
  }, [searching, query, settled]);
  // A restarted page, or one that showed another chat meanwhile, reports this chat with find closed.
  const lost = searching && focused && state?.available === true && !state.open;
  useEffect(() => {
    if (!lost) return;
    const { query: replayed, current } = latest.current;
    if (current > 0) command(chatId, 'query', replayed, current);
    else command(chatId, 'query', replayed);
  }, [lost, chatId, command]);
  useEffect(
    () => () => {
      if (latest.current.searching) command(chatId, 'close');
    },
    [chatId, command],
  );
  return { searching, query, search, state, available: state?.available === true, open, close };
}
