/** Shared state helpers for the jsdom suites; the thread list itself lives in `aui-mock`. */
import { useSessionListLoadState } from '@/features/sessions/runtime/list-load-state';
import { useSessionTabsStore } from '../store';
import { SESSION_TABS_STORAGE_KEY } from '../tabs-model';
import { aui, switchToThread, type Item } from './aui-mock';

export { aui, switchToThread, type Item };

export function resetTabs(): void {
  aui.items = [];
  aui.isLoading = true;
  aui.mainThreadId = null;
  switchToThread.mockReset();
  localStorage.clear();
  useSessionTabsStore.setState({ tabIds: [], previewId: null, draftId: null, hydrated: false });
  useSessionListLoadState.setState({ loaded: false });
}

/** A settled, real list: what `adapter.list()` returning looks like to the sync hook. */
export function settledList(items: Item[]): void {
  aui.items = items;
  aui.isLoading = false;
  useSessionListLoadState.setState({ loaded: true });
}

/** The strip's state, seeded directly: the membership seam is not mounted in component suites. */
export function seedStrip(items: Item[], active: string | null, tabIds: string[], previewId: string | null = null) {
  aui.items = items;
  aui.mainThreadId = active;
  useSessionTabsStore.setState({ tabIds, previewId, draftId: null, hydrated: true });
}

export const persist = (payload: unknown) => localStorage.setItem(SESSION_TABS_STORAGE_KEY, JSON.stringify(payload));

export function readPersisted(): unknown {
  const raw = localStorage.getItem(SESSION_TABS_STORAGE_KEY);
  return raw === null ? null : JSON.parse(raw);
}
