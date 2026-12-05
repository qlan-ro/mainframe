/**
 * Windowed transcript history: the newest window arrives with `session/resume`
 * and older pages on demand through `_mainframe.dev/history_page`. These are
 * the state shapes the transcript, the loader and the chat list share.
 */
import { HistoryStateSchema, type HistoryState } from '@qlan-ro/mainframe-types';

export type { HistoryState };

/** What every window and page request asks for: containers bound the page, items bound a large container. */
export const HISTORY_CONTAINERS = 40;
export const HISTORY_ITEMS = 80;

/** The state a list renders: what the daemon still holds plus the loader's progress. */
export interface HistoryView extends HistoryState {
  loading: boolean;
  error?: string;
}

/** A chat whose whole transcript is held — also what a daemon without windowing implies. */
export const WHOLE_HISTORY: HistoryState = { hasMore: false };
export const IDLE_HISTORY: HistoryView = { hasMore: false, loading: false };

export function parseHistoryMeta(raw: unknown): HistoryState | undefined {
  const parsed = HistoryStateSchema.safeParse(raw);
  if (!parsed.success) return undefined;
  const { hasMore, floorItemId, contextItemIds } = parsed.data;
  return {
    hasMore,
    ...(floorItemId !== undefined ? { floorItemId } : {}),
    ...(contextItemIds !== undefined ? { contextItemIds } : {}),
  };
}
