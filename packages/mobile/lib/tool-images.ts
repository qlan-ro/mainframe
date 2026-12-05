import type { ToolResultImage } from '@qlan-ro/mainframe-types';
import { getToolImage, isToolImageReference } from './api';
import { useServersStore } from '../store/servers';

/**
 * Deferred tool-result images (`lazyToolImages`): the pixels behind a
 * daemon-relative reference, fetched on demand. Entries are keyed by the whole
 * reference including its `v` content version, so a revised result (new
 * version) never reuses stale pixels. Requests for one reference share a
 * single fetch, the cache is bounded by the characters of base64 it holds, a
 * failed request is evicted so it can be retried, and the cache is dropped
 * when the active server changes (a reference only means something to the
 * daemon that issued it).
 */
const MAX_CACHE_CHARS = 16 * 1024 * 1024;
/** Phones should not open a request per thumbnail of a long gallery at once. */
const MAX_CONCURRENT = 4;

interface Entry {
  pending: Promise<ToolResultImage>;
  image?: ToolResultImage;
  chars: number;
}

const cache = new Map<string, Entry>();
let generation = 0;
let active = 0;
const queue: Array<() => void> = [];

function clear(): void {
  generation += 1;
  cache.clear();
}

let activeServer = useServersStore.getState().activeId;
useServersStore.subscribe((state) => {
  if (state.activeId === activeServer) return;
  activeServer = state.activeId;
  clear();
});

function release(): void {
  active -= 1;
  queue.shift()?.();
}

function limited<T>(run: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      active += 1;
      run().then(resolve, reject).finally(release);
    };
    if (active < MAX_CONCURRENT) start();
    else queue.push(start);
  });
}

function trim(): void {
  let chars = 0;
  for (const entry of cache.values()) chars += entry.chars;
  for (const [uri, entry] of cache) {
    if (chars <= MAX_CACHE_CHARS) break;
    // An entry still loading holds nothing yet; it is accounted for when it settles.
    if (!entry.image) continue;
    cache.delete(uri);
    chars -= entry.chars;
  }
}

/** The pixels of a reference already fetched, if the cache still holds them. */
export function peekToolImage(uri: string): ToolResultImage | undefined {
  return cache.get(uri)?.image;
}

/** Fetches the original pixels behind `uri`; rejects for anything but a daemon-relative image reference. */
export function loadToolImage(uri: string): Promise<ToolResultImage> {
  if (!isToolImageReference(uri)) return Promise.reject(new Error('Invalid tool image reference'));
  const found = cache.get(uri);
  if (found) {
    // Most recently used entries are evicted last.
    cache.delete(uri);
    cache.set(uri, found);
    return found.pending;
  }
  const mine = generation;
  const entry: Entry = { pending: limited(() => getToolImage(uri)), chars: 0 };
  cache.set(uri, entry);
  entry.pending.then(
    (image) => {
      if (mine !== generation || cache.get(uri) !== entry) return;
      entry.image = image;
      entry.chars = image.data.length;
      trim();
    },
    () => {
      if (cache.get(uri) === entry) cache.delete(uri);
    },
  );
  return entry.pending;
}

/** Forgets every cached and pending image. */
export function clearToolImages(): void {
  clear();
}
