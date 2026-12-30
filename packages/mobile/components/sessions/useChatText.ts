import { useEffect, useEffectEvent, useState } from 'react';
import type { ChatTextHit } from '@qlan-ro/mainframe-client-core/api/chat-reading';
import { searchChatText } from '../../lib/api';

const WAIT_MS = 300;
/** The most chats the worker reads in one request. */
const BATCH = 24;
const ENOUGH = 20;
const NOTHING: ReadonlyMap<string, ChatTextHit> = new Map();

interface Found {
  term: string;
  hits: ReadonlyMap<string, ChatTextHit>;
  done: boolean;
  /** Some chats couldn't be read. */
  partial?: boolean;
}

async function readAll(ids: string[], term: string, signal: AbortSignal, report: (found: Found) => void) {
  const hits = new Map<string, ChatTextHit>();
  let partial = false;
  try {
    for (let at = 0; at < ids.length && hits.size < ENOUGH; at += BATCH) {
      const answer = await searchChatText(ids.slice(at, at + BATCH), term, signal);
      if (signal.aborted) return;
      for (const hit of answer.hits) hits.set(hit.id, hit);
      partial ||= answer.skipped > 0;
      if (answer.hits.length) report({ term, hits: new Map(hits), done: false });
    }
  } catch {
    partial = true;
  }
  if (!signal.aborted) report({ term, hits, done: true, partial });
}

/** Where the chats of `ids`, newest first, say `query`. Starts once the whole list is `ready`. */
export function useChatText(query: string, ids: string[], ready: boolean) {
  const term = query.trim();
  const [found, setFound] = useState<Found>({ term: '', hits: NOTHING, done: true });
  const wanted = ready && term.length > 1 && ids.length > 0;
  // The order changes with every answer an agent gives; one search goes through the list once.
  const start = useEffectEvent((signal: AbortSignal) => void readAll(ids, term, signal, setFound));
  useEffect(() => {
    if (!wanted) return;
    const controller = new AbortController();
    const timer = setTimeout(() => start(controller.signal), WAIT_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [wanted, term]);
  const current = found.term === term;
  return {
    said: current ? found.hits : NOTHING,
    reading: wanted && !(current && found.done),
    partial: current && found.partial === true,
  };
}
