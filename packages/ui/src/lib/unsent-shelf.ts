/**
 * What a person has written and neither sent nor saved, while its field is not on screen. Every shelf
 * is per worker, because two workers can have a chat or a draft with the same id.
 *
 * In memory only, like the fields themselves. An entry leaves when its field takes it back, when it is
 * sent, saved or discarded, or with its worker.
 */
type Gone = (workerId: string) => boolean;
type Entries<T> = Map<string, T>;

export interface Shelf<T> {
  keep(workerId: string, id: string, value: T): void;
  peek(workerId: string, id: string): T | undefined;
  /** Reads an entry and removes it. */
  take(workerId: string, id: string): T | undefined;
  entries(): [string, string, T][];
  ids(workerId: string): string[];
}

const shelves = new Set<Map<string, Entries<unknown>>>();

export function createShelf<T>(): Shelf<T> {
  const workers = new Map<string, Entries<T>>();
  shelves.add(workers);
  const peek = (workerId: string, id: string) => workers.get(workerId)?.get(id);
  return {
    keep(workerId, id, value) {
      const entries = workers.get(workerId) ?? new Map<string, T>();
      workers.set(workerId, entries.set(id, value));
    },
    peek,
    take(workerId, id) {
      const value = peek(workerId, id);
      workers.get(workerId)?.delete(id);
      return value;
    },
    entries: () =>
      [...workers].flatMap(([worker, entries]) =>
        [...entries].map(([id, value]): [string, string, T] => [worker, id, value]),
      ),
    ids: (workerId) => [...(workers.get(workerId)?.keys() ?? [])],
  };
}

const listeners: ((gone: Gone, account?: string) => void)[] = [];
export const onWorkersForgotten = (listener: (gone: Gone, account?: string) => void): void =>
  void listeners.push(listener);

/** The person can no longer reach these workers, so nothing written for them can come back. */
export function forgetWorkers(gone: Gone, account?: string): void {
  for (const listener of listeners) listener(gone, account);
  for (const workers of shelves) for (const id of [...workers.keys()]) if (gone(id)) workers.delete(id);
}
