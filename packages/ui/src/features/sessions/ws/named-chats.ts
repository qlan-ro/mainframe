import type { ListOutcome } from '../runtime/list-load-state';

/** Reads the chats that events name: at once, then together at most every 200 ms. */
const WINDOW_MS = 200;
/** Past this a single full list costs less than naming them. */
const MAX_NAMED = 50;

interface Deps<T> {
  /** False while a full list is on its way: the names wait for `resume`. */
  ready: () => boolean;
  read: (ids: string[]) => Promise<T>;
  /** `newer` arrived whole in the meantime: leave those rows alone. */
  apply: (ids: string[], answer: T, newer: ReadonlySet<string>) => void;
  readAll: () => Promise<ListOutcome>;
}

interface Waiter {
  ids: Set<string>;
  done: (outcome: ListOutcome) => void;
}

export function namedChats<T>({ ready, read, apply, readAll }: Deps<T>) {
  const wanted = new Set<string>();
  /** Arrived whole with an event after the read under way began: that answer may be older. */
  let overtaken: Set<string> | null = null;
  let cooling: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  let waiters: Waiter[] = [];

  /** Answers whoever waits for these, except for the ones asked again since. */
  function settle(ids: readonly string[], outcome: ListOutcome): void {
    const read = ids.filter((id) => !wanted.has(id));
    waiters = waiters.filter((waiter) => {
      for (const id of read) waiter.ids.delete(id);
      if (waiter.ids.size > 0) return true;
      waiter.done(outcome);
      return false;
    });
  }

  const readEverything = (ids: readonly string[]): void => void readAll().then((outcome) => settle(ids, outcome));

  async function readNow(ids: string[], changed: ReadonlySet<string>): Promise<void> {
    try {
      const answer = await read(ids);
      if (disposed) return;
      if (!ready()) return ids.forEach((id) => wanted.add(id));
      for (const id of ids) if (changed.has(id)) wanted.add(id);
      apply(ids, answer, changed);
      settle(ids, 'refreshed');
    } catch {
      if (!disposed) readEverything(ids);
    }
  }

  async function run(): Promise<void> {
    if (disposed || overtaken || cooling || wanted.size === 0 || !ready()) return;
    const ids = [...wanted];
    wanted.clear();
    cooling = setTimeout(() => {
      cooling = null;
      void run();
    }, WINDOW_MS);
    if (ids.length > MAX_NAMED) return readEverything(ids);
    overtaken = new Set();
    await readNow(ids, overtaken);
    overtaken = null;
    void run();
  }

  return {
    /** Resolves once these are read, or the full list that stands in for a failed read is. */
    request(ids: readonly string[]): Promise<ListOutcome> {
      if (disposed || ids.length === 0) return Promise.resolve('stale');
      for (const id of ids) wanted.add(id);
      const answered = new Promise<ListOutcome>((done) => waiters.push({ ids: new Set(ids), done }));
      void run();
      return answered;
    },
    overtake: (id: string): void => void overtaken?.add(id),
    resume: (): void => void run(),
    dispose(): void {
      disposed = true;
      if (cooling != null) clearTimeout(cooling);
      waiters.forEach(({ done }) => done('stale'));
      waiters = [];
    },
  };
}
