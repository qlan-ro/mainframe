import { create } from 'zustand';
import type {
  TranscriptMessage,
  TranscriptMessageLike,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import type { HistoryPageResult } from '@qlan-ro/mainframe-types';
import { AcpItemAccumulator } from '@qlan-ro/mainframe-client-core/transcript/view-model/acp-item-accumulator';
import { TranscriptConverter } from '../../view-model/convert-acp-item';
import { normalizeMessage } from '../../view-model/aui-bridge';
import {
  SUBAGENT_PAGES_KEPT,
  firstWindow,
  hasNewer,
  landNewer,
  landOlder,
  newerCursor,
  olderCursor,
  type Landed,
  type PageCursor,
  type PageWindow,
} from './subagent-window';

export type LoadSide = 'open' | 'older' | 'newer';

interface Entry {
  accumulator: AcpItemAccumulator;
  converter: TranscriptConverter;
  /** Converted → normalized message: an untouched container keeps its message object, so its row does not render again. */
  native: WeakMap<TranscriptMessageLike, TranscriptMessage>;
  messages: readonly TranscriptMessage[];
  window: PageWindow;
  /** The floor to page before: more is above the held window. */
  before?: string;
  /** Pages below the held window were dropped: the steps do not reach the agent's end. */
  later: boolean;
  gaps?: readonly string[];
  loading: boolean;
  /** Which way the load in flight goes, or the failed one went (Retry repeats it). */
  side?: LoadSide;
  error?: boolean;
  refreshRequested?: { request: RequestPage; preserve: boolean };
  /** The held pages were read by a refresh once the agent ended: they are final. */
  settled?: boolean;
}

export type SubagentHistoryEntry = Entry;
export type RequestPage = (before?: string, untilItemId?: string) => Promise<HistoryPageResult>;
export const useSubagentHistoryStore = create<{ entries: ReadonlyMap<string, Entry> }>(() => ({ entries: new Map() }));
/** `scope` narrows the identity further: a workflow agent's run and native ids, so a retry at the same index is apart. */
export const historyKey = (chatId: string, agentId: string, ...scope: string[]) =>
  JSON.stringify([chatId, agentId, ...scope]);

export function releaseSubagentHistory(chatId: string) {
  const entries = new Map(useSubagentHistoryStore.getState().entries);
  const prefix = JSON.stringify([chatId]).slice(0, -1) + ',';
  for (const key of entries.keys()) if (key.startsWith(prefix)) entries.delete(key);
  useSubagentHistoryStore.setState({ entries });
}

const current = (key: string) => useSubagentHistoryStore.getState().entries.get(key);

function save(key: string, entry: Entry) {
  const entries = new Map(useSubagentHistoryStore.getState().entries);
  entries.delete(key);
  entries.set(key, entry);
  if (entries.size > 64) entries.delete(entries.keys().next().value!);
  useSubagentHistoryStore.setState({ entries });
}

function emptyEntry(): Entry {
  return {
    accumulator: new AcpItemAccumulator(),
    converter: new TranscriptConverter(),
    native: new WeakMap(),
    messages: [],
    window: firstWindow(undefined, false),
    later: false,
    loading: true,
    side: 'open',
  };
}

/** The entry after its accumulator changed: messages converted again, cursors read off the window. */
function settled(entry: Entry, window: PageWindow): Entry {
  const native = (like: TranscriptMessageLike) => {
    let message = entry.native.get(like);
    if (!message) entry.native.set(like, (message = normalizeMessage(like)));
    return message;
  };
  const messages = entry.converter.convert(entry.accumulator.itemsInOrder, () => new Date(0)).map(native);
  return {
    ...entry,
    messages,
    window,
    before: olderCursor(window)?.before,
    later: Boolean(entry.gaps?.length) || hasNewer(window),
    loading: false,
    side: undefined,
    error: false,
  };
}

function checked(page: HistoryPageResult): HistoryPageResult {
  if (page.stale || (page.hasMore && !page.floorItemId)) throw new Error('Invalid sub-agent page cursor');
  return page;
}

const ask = (request: RequestPage, cursor: PageCursor) =>
  cursor.until ? request(cursor.before, cursor.until) : request(cursor.before);

/** The newest page alone, as on open. */
async function openWindow(request: RequestPage): Promise<Entry> {
  const page = checked(await request());
  const entry = emptyEntry();
  entry.accumulator.prepend(page.updates ?? []);
  return settled(entry, firstWindow(page.floorItemId ?? entry.accumulator.itemsInOrder[0]?.id, page.hasMore));
}

function apply(entry: Entry, landed: Landed): Entry {
  if (landed.dropFrom) entry.accumulator.trimFrom(landed.dropFrom);
  if (landed.dropBefore) entry.accumulator.trimBefore(landed.dropBefore);
  const { window } = landed;
  const { top, bottom, floors } = window;
  const gaps = entry.gaps?.filter((floor) => floors.includes(floor)) ?? [];
  // An exact cursor across an unresolved gap could fetch more than one page.
  if (floors.slice(0, top + 1).some((floor) => gaps.includes(floor))) {
    return settled(
      { ...entry, gaps: gaps.filter((floor) => floors.indexOf(floor) > top) },
      {
        floors: floors.slice(top),
        top: 0,
        bottom: bottom - top,
        start: false,
      },
    );
  }
  return settled({ ...entry, gaps }, window);
}

async function refreshWindow(entry: Entry, request: RequestPage): Promise<Entry> {
  const page = checked(await request());
  const floor = page.floorItemId;
  const held = entry.accumulator.itemsInOrder;
  const tail = held[held.length - 1];
  const window = { ...entry.window, floors: entry.window.floors.slice(0, entry.window.bottom + 1) };
  const gaps = (entry.gaps ?? []).filter((gap) => window.floors.includes(gap));
  if (floor && tail && !entry.accumulator.has(floor)) {
    const bridge = await request(floor, tail.id);
    if (bridge.stale) {
      entry.accumulator.append(page.updates ?? [], true);
      return trackGapPage(entry, window, floor, page.hasMore ? [...gaps, floor] : gaps);
    }
    entry.accumulator.append(checked(bridge).updates ?? []);
  }
  entry.accumulator.append(page.updates ?? [], true);
  return settled({ ...entry, gaps }, window);
}

function trackGapPage(entry: Entry, window: PageWindow, floor: string, gaps: readonly string[]): Entry {
  const heldFloors = new Set(window.floors.slice(window.top, window.bottom + 1));
  heldFloors.add(floor);
  const floors = entry.accumulator.itemsInOrder.map(({ id }) => id).filter((id) => heldFloors.has(id));
  const older = window.floors.slice(0, window.top);
  const newer = window.floors.slice(window.bottom + 1);
  const overflow = Math.max(0, floors.length - SUBAGENT_PAGES_KEPT);
  const next = { ...window, floors: [...older, ...floors, ...newer], bottom: older.length + floors.length - 1 };
  if (!overflow) return settled({ ...entry, gaps }, next);

  const top = older.length + overflow;
  return apply({ ...entry, gaps }, { window: { ...next, top }, dropBefore: next.floors[top] });
}

async function fillGap(entry: Entry, request: RequestPage, before: string): Promise<Entry> {
  const page = checked(await request(before));
  const { floor: first, overlaps } = entry.accumulator.insertBefore(before, page.updates ?? []);
  const gaps = entry.gaps?.filter((gap) => gap !== before) ?? [];
  const floor = page.floorItemId ?? first;
  if (!first || !floor) return settled({ ...entry, gaps }, entry.window);
  if (!overlaps && page.hasMore && floor !== before) gaps.push(floor);
  return trackGapPage(entry, entry.window, floor, gaps);
}

/** One page further along `side`, applied to the entry; a stale cursor opens the newest page again. */
async function step(entry: Entry, side: LoadSide, request: RequestPage, preserve: boolean): Promise<Entry> {
  if (side === 'open') {
    if (!preserve || !entry.accumulator.itemsInOrder.length) return openWindow(request);
    return refreshWindow(entry, request);
  }
  const { gaps } = entry;
  const gap = gaps
    ?.slice()
    .reverse()
    .find((floor) => entry.accumulator.has(floor));
  if (side === 'newer' && gap) return fillGap(entry, request, gap);
  const cursor = side === 'older' ? olderCursor(entry.window) : newerCursor(entry.window);
  if (!cursor) return settled(entry, entry.window);
  const page = await ask(request, cursor);
  if (page.stale) return openWindow(request);
  checked(page);
  if (side === 'older') {
    const updates = page.updates ?? [];
    if (!updates.length) return settled(entry, entry.window);
    entry.accumulator.prepend(updates);
    // The daemon names the page by its first item; the first item held now is the same one.
    const floor = page.floorItemId ?? entry.accumulator.itemsInOrder[0]!.id;
    return apply(entry, landOlder(entry.window, floor, page.hasMore));
  }
  const landed = landNewer(entry.window, page.floorItemId);
  if (!landed) return openWindow(request);
  entry.accumulator.append(page.updates ?? []);
  return apply(entry, landed);
}

/** Lets go of a request that doesn't answer, so the page can be asked for again. */
export function abandonSubagentPage(key: string) {
  const entry = current(key);
  if (entry?.loading) save(key, { ...entry, loading: false, error: true });
}

/**
 * Loads the newest page on open (or again after an error), or one page above or below the held
 * window. At most `SUBAGENT_PAGES_KEPT` pages are held: the page furthest from the one that
 * landed is dropped, and it loads again when the reader scrolls back to it.
 */
export async function loadSubagentPage(
  key: string,
  request: RequestPage,
  side: LoadSide = 'open',
  refresh = false,
  preserve = false,
) {
  const existing = current(key);
  if (existing?.loading) {
    if (side === 'open' && refresh) existing.refreshRequested = { request, preserve };
    return;
  }
  if (side === 'open' && existing && !existing.error && !refresh) return;
  if (side === 'older' && !existing?.before) return;
  if (side === 'newer' && !existing?.later) return;
  let loading: Entry =
    existing && (side !== 'open' || preserve) ? { ...existing, loading: true, side, error: false } : emptyEntry();
  save(key, loading);
  for (;;) {
    const next = await fetchPage(key, loading, side, request, preserve);
    if (current(key) !== loading) return;
    const refreshRequest = loading.refreshRequested;
    if (!refreshRequest) {
      save(key, side === 'open' && refresh && !next.error ? { ...next, settled: true } : next);
      return;
    }
    ({ request, preserve } = refreshRequest);
    side = 'open';
    refresh = true;
    loading = preserve ? { ...next, loading: true, side, refreshRequested: undefined } : emptyEntry();
    save(key, loading);
  }
}

async function fetchPage(
  key: string,
  loading: Entry,
  side: LoadSide,
  request: RequestPage,
  preserve: boolean,
): Promise<Entry> {
  // The accumulator is shared with the entry that replaced this one, so a late answer must not reach it.
  const whileCurrent: RequestPage = async (...cursor) => {
    const page = await request(...cursor);
    if (current(key) !== loading) throw new Error('Superseded sub-agent page');
    return page;
  };
  try {
    return await step(loading, side, whileCurrent, preserve);
  } catch {
    return { ...loading, loading: false, error: true };
  }
}
