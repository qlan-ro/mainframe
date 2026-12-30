/**
 * Where each session stands in the sidebar: when the person last wrote in it. One that is new here starts
 * at its last change, and one an agent started beside the session it came from. Work never moves a row, and
 * writing on another device does once its worker says so.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardedStorage } from '@/lib/guarded-storage';

type Places = Readonly<Record<string, number>>;
export interface Placed {
  id: string;
  remoteId?: string;
  custom: { updatedAt: number; lastWrittenAt?: number; createdByChatId?: string };
}

const NAME = 'mf:session-places';
const KEPT = 2000;
const keyOf = (worker: string, chat: string) => `${worker}\n${chat}`;

export const useSessionPlaces = create<{ places: Places }>()(
  persist((): { places: Places } => ({ places: {} }), { name: NAME, storage: guardedStorage() }),
);

export function placeIn(places: Places, worker: string, { id, remoteId, custom }: Placed): number {
  const own = places[keyOf(worker, remoteId ?? id)] ?? custom.lastWrittenAt;
  if (own !== undefined) return Math.max(own, custom.lastWrittenAt ?? 0);
  return (custom.createdByChatId && places[keyOf(worker, custom.createdByChatId)]) || custom.updatedAt;
}

function put(added: Places): void {
  const all = Object.entries({ ...useSessionPlaces.getState().places, ...added });
  const kept = all.length > KEPT ? all.sort(([, a], [, b]) => b - a).slice(0, KEPT) : all;
  useSessionPlaces.setState({ places: Object.fromEntries(kept) });
}

/** Gives every session that has none its first place, and lifts the ones written in since on another device. */
export function placeNew(worker: string, items: readonly Placed[]): void {
  const { places } = useSessionPlaces.getState();
  const fresh = items.filter((item) => {
    const own = places[keyOf(worker, item.remoteId ?? item.id)];
    return own === undefined || own < (item.custom.lastWrittenAt ?? 0);
  });
  if (!fresh.length) return;
  put(
    Object.fromEntries(fresh.map((item) => [keyOf(worker, item.remoteId ?? item.id), placeIn(places, worker, item)])),
  );
}

/** The person wrote in it: it goes above every other one, also when a worker's clock runs ahead. */
export function placeFirst(worker: string, chat: string): void {
  const highest = Object.values(useSessionPlaces.getState().places).reduce((a, b) => Math.max(a, b), 0);
  put({ [keyOf(worker, chat)]: Math.max(Date.now(), highest + 1) });
}

if (typeof window !== 'undefined')
  window.addEventListener('storage', (event) => {
    if (event.key === NAME) void useSessionPlaces.persist.rehydrate();
  });
