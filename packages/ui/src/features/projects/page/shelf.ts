import { useCallback, useEffect } from 'react';
import { create } from 'zustand';

export interface ShelfEntry<T> {
  /** The last answer. A failed refresh keeps it. */
  value?: T;
  failed?: boolean;
}

export interface ShelfSource<T> {
  key: string;
  load: () => Promise<T>;
}

/** One cached read per key, shared by every screen that shows it and refreshed while any of them is open. */
export function createShelf<T>(refreshMs = 30_000) {
  const useEntries = create<Record<string, ShelfEntry<T>>>(() => ({}));
  const reads = new Map<string, symbol>();

  async function read({ key, load }: ShelfSource<T>, again = false) {
    if (reads.has(key) && !again) return;
    const ticket = Symbol(key);
    reads.set(key, ticket);
    const entry = await load().then(
      (value): ShelfEntry<T> => ({ value }),
      (): ShelfEntry<T> => ({ value: useEntries.getState()[key]?.value, failed: true }),
    );
    if (reads.get(key) !== ticket) return;
    reads.delete(key);
    useEntries.setState({ [key]: entry });
  }

  /** Pass a memoized list: a new one reads everything again. */
  function useShelf(sources: readonly ShelfSource<T>[]) {
    const entries = useEntries();
    useEffect(() => {
      const refresh = () => {
        if (!document.hidden) for (const source of sources) void read(source);
      };
      refresh();
      const timer = setInterval(refresh, refreshMs);
      window.addEventListener('focus', refresh);
      return () => {
        clearInterval(timer);
        window.removeEventListener('focus', refresh);
      };
    }, [sources]);
    const reload = useCallback(() => {
      for (const source of sources) void read(source, true);
    }, [sources]);
    return { entries: sources.map(({ key }) => entries[key]), reload };
  }

  function clear() {
    reads.clear();
    useEntries.setState({}, true);
  }

  return { useShelf, clear };
}
