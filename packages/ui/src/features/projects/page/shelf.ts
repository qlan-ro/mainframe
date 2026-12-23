import { useCallback, useEffect } from 'react';
import { create } from 'zustand';
import { followProject, type Seen } from '../../cloud/project-poll';

export interface ShelfEntry<T> {
  /** The last answer. A failed refresh keeps it. */
  value?: T;
  failed?: boolean;
}

export interface ShelfSource<T> {
  key: string;
  load: () => Promise<T>;
  /** The shared project it reads: then Cloud's revision decides when it is read again. */
  project?: { id: string; signal: AbortSignal };
}

type Loop = ReturnType<typeof followProject> & { count: number };
type Read<T> = (source: ShelfSource<T>) => Promise<boolean>;

/** One loop per project, however many screens show it. A screen that opens later reads nothing that is still current. */
function projectLoops<T>(everyMs: number, read: Read<T>, has: (key: string) => boolean) {
  const loops = new Map<string, Loop>();
  const seen = new Map<string, Seen>();
  function start(source: ShelfSource<T>, { id: projectId, signal }: NonNullable<ShelfSource<T>['project']>): Loop {
    const last = has(source.key) ? seen.get(source.key) : undefined;
    return { count: 0, ...followProject({ projectId, signal, everyMs, seen: last, read: () => read(source) }) };
  }
  function follow(source: ShelfSource<T>, project: NonNullable<ShelfSource<T>['project']>) {
    const { key } = source;
    const loop = loops.get(key) ?? start(source, project);
    loop.count++;
    loops.set(key, loop);
    return () => {
      if (--loop.count > 0) return;
      const last = loop.seen();
      if (last) seen.set(key, last);
      loop.stop();
      loops.delete(key);
    };
  }
  return { follow, forget: () => seen.clear() };
}

/** One cached read per key, shared by every screen that shows it and refreshed while any of them is open. */
export function createShelf<T>(refreshMs = 30_000) {
  const useEntries = create<Record<string, ShelfEntry<T>>>(() => ({}));
  const reads = new Map<string, symbol>();

  async function read({ key, load }: ShelfSource<T>, again = false) {
    if (reads.has(key) && !again) return false;
    const ticket = Symbol(key);
    reads.set(key, ticket);
    const entry = await load().then(
      (value): ShelfEntry<T> => ({ value }),
      (): ShelfEntry<T> => ({ value: useEntries.getState()[key]?.value, failed: true }),
    );
    if (reads.get(key) !== ticket) return false;
    reads.delete(key);
    useEntries.setState({ [key]: entry });
    return !entry.failed;
  }
  const loops = projectLoops(refreshMs, read, (key) => useEntries.getState()[key]?.value !== undefined);

  /** Pass a memoized list: a new one reads everything again. */
  function useShelf(sources: readonly ShelfSource<T>[]) {
    const entries = useEntries();
    useEffect(() => {
      const refresh = () => {
        if (!document.hidden) for (const source of sources) if (!source.project) void read(source);
      };
      refresh();
      const stops = sources.flatMap((source) => (source.project ? [loops.follow(source, source.project)] : []));
      const timer = setInterval(refresh, refreshMs);
      window.addEventListener('focus', refresh);
      return () => {
        clearInterval(timer);
        stops.forEach((stop) => stop());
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
    loops.forget();
    useEntries.setState({}, true);
  }

  return { useShelf, clear };
}
