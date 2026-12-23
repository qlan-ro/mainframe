import { create } from 'zustand';

/** The two tabs of Home and of a project's page. */
export type ViewTab = 'overview' | 'chat';

interface ViewTabsState {
  /** By project id, or `MY_WORK` for Home. A page with no entry chooses its own first tab. */
  tabs: Readonly<Record<string, ViewTab>>;
  show: (pageId: string, tab: ViewTab) => void;
}

export const useViewTabs = create<ViewTabsState>((set) => ({
  tabs: {},
  show: (pageId, tab) => set((s) => ({ tabs: { ...s.tabs, [pageId]: tab } })),
}));
