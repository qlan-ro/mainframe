import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { workerApi, type WorkerApi } from '../../projects/placement/worker-client';

type Read = (api: WorkerApi, item: string) => Promise<string[]>;
/** By worker and item. Null for what couldn't be read. */
type Found = ReadonlyMap<string, string[] | null>;

const idOf = (workerId: string, item: string) => `${workerId}\n${item}`;

/** Two at a time, so a slow worker isn't flooded. */
async function inTurn(items: readonly string[], live: () => boolean, run: (item: string) => Promise<void>) {
  const queue = [...items];
  async function next() {
    while (live() && queue.length) await run(queue.shift()!);
  }
  await Promise.all([next(), next()]);
}

/** Asks a worker about each item once, and keeps what it answers, as it comes, until the dialog that asks closes. */
export function useWorkerAnswers(workerId: string, items: readonly string[], enabled: boolean, read: Read) {
  const [found, setFound] = useState<Found>(() => new Map());
  const asked = useRef(new Set<string>());
  const open = useRef(false);
  useLayoutEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const key = JSON.stringify([workerId, items]);
  useEffect(() => {
    if (!enabled) return;
    const [worker, wanted] = JSON.parse(key) as [string, string[]];
    const fresh = wanted.filter((item) => !asked.current.has(idOf(worker, item)));
    if (!fresh.length) return;
    for (const item of fresh) asked.current.add(idOf(worker, item));
    const keep = (item: string, answer: string[] | null) => {
      const id = idOf(worker, item);
      // The next search may ask again.
      if (!answer) asked.current.delete(id);
      setFound((before) => new Map(before).set(id, answer));
    };
    const ask = (api: WorkerApi) =>
      inTurn(
        fresh,
        () => open.current,
        async (item) => keep(item, await read(api, item).catch(() => null)),
      );
    void workerApi(worker).then(ask, () => fresh.forEach((item) => keep(item, null)));
  }, [enabled, key, read]);

  return useMemo(() => {
    const [worker, wanted] = JSON.parse(key) as [string, string[]];
    const byId = new Map(wanted.map((item) => [idOf(worker, item), item]));
    // In the order they came, so a late one goes under the others.
    const answers = new Map(
      [...found].flatMap(([id, answer]) => (answer && byId.has(id) ? [[byId.get(id)!, answer]] : [])),
    );
    return { answers, loading: enabled && [...byId.keys()].some((id) => !found.has(id)) };
  }, [enabled, found, key]);
}
