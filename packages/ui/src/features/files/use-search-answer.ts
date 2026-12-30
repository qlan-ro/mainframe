import { useEffect, useRef, useState } from 'react';

export function useDebounce<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState<T>(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs]);
  return debounced;
}

interface Answer<T> {
  /** Where these results are. */
  place: string | null;
  /** The query these results are for. */
  query: string | null;
  results: T[];
  failed: boolean;
}
const NO_ANSWER: Answer<never> = { place: null, query: null, results: [], failed: false };

interface SearchOptions {
  /** Names where `search` looks. Results from one place never show in another. */
  place: string;
  query: string;
  enabled: boolean;
  minLength: number;
}

/** A search that waits until typing pauses and shows only the answer to what is typed now. */
export function useSearchAnswer<T>(
  search: (query: string) => Promise<T[]>,
  { place, query, enabled, minLength }: SearchOptions,
) {
  const debounced = useDebounce(query, 300);
  const [again, setAgain] = useState(0);
  const [latest, setAnswer] = useState<Answer<T>>(NO_ANSWER);
  const reqIdRef = useRef(0);
  const ask = useRef(search);
  ask.current = search;
  useEffect(() => {
    // Bumped before the length check too, so a late response cannot land.
    const reqId = ++reqIdRef.current;
    if (!enabled || debounced.trim().length < minLength) {
      setAnswer(NO_ANSWER);
      return;
    }
    ask
      .current(debounced)
      .then((results) => {
        if (reqId === reqIdRef.current) setAnswer({ place, query: debounced, results, failed: false });
      })
      .catch((error) => {
        if (reqId !== reqIdRef.current) return;
        console.warn('[search] failed', error);
        setAnswer({ place, query: debounced, results: [], failed: true });
      });
  }, [place, enabled, debounced, minLength, again]);
  const wanted = enabled && query.trim().length >= minLength;
  const answer = latest.place === place ? latest : NO_ANSWER;
  return {
    results: answer.results,
    failed: answer.failed,
    retry: () => {
      setAnswer(NO_ANSWER);
      setAgain((count) => count + 1);
    },
    searched: answer.query !== null,
    loading: wanted && answer.query !== query,
  };
}
