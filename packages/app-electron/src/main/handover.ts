/** What reaches the app from outside waits here until the page takes it, once. The page may not be up yet. */
import type { Arrivals } from '@qlan-ro/mainframe-types';

const waiting = new Map<keyof Arrivals, unknown>();
let link: string | null = null;

export const keepArrival = <K extends keyof Arrivals>(kind: K, value: Arrivals[K]) => void waiting.set(kind, value);
export const isWaiting = (kind: keyof Arrivals) => waiting.has(kind);

export function takeArrival(kind: keyof Arrivals): unknown {
  const value = waiting.get(kind) ?? null;
  waiting.delete(kind);
  return value;
}

export const keepLink = (opened: string) => void (link = opened);

export function takeLink(): string | null {
  const taken = link;
  link = null;
  return taken;
}
