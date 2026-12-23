/**
 * How the sidebar shows projects: folds, pins, hidden projects and whether a
 * folded project shows its activity. Project ids are unique across workers, so
 * one list serves them all.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface SidebarPrefsState {
  /** Only what the person chose; a project with no entry takes the sidebar's default. */
  folded: Readonly<Record<string, boolean>>;
  pinnedProjects: readonly string[];
  /** Named by what is hidden, so a new project shows. */
  hiddenProjects: readonly string[];
  activityInFolded: boolean;
  /** Workers whose old project filter became hidden projects. */
  convertedFilters: readonly string[];
  setFolded: (projectId: string, folded: boolean) => void;
  setProjectPinned: (projectId: string, pinned: boolean) => void;
  setProjectsHidden: (projectIds: readonly string[], hidden: boolean) => void;
  setActivityInFolded: (shown: boolean) => void;
  /** Drops a removed project's choices. */
  forgetProject: (projectId: string) => void;
  /** Hides what `filter` left out of `projectIds`, once per worker. An empty filter showed everything. */
  convertProjectFilter: (workerId: string, filter: ReadonlySet<string>, projectIds: readonly string[]) => void;
}

function withIds(list: readonly string[], ids: readonly string[], present: boolean): string[] {
  const others = list.filter((id) => !ids.includes(id));
  return present ? [...others, ...ids] : others;
}

export const useSidebarPrefs = create<SidebarPrefsState>()(
  persist(
    (set) => ({
      folded: {},
      pinnedProjects: [],
      hiddenProjects: [],
      activityInFolded: true,
      convertedFilters: [],
      setFolded: (projectId, folded) => set((s) => ({ folded: { ...s.folded, [projectId]: folded } })),
      setProjectPinned: (projectId, pinned) =>
        set((s) => ({ pinnedProjects: withIds(s.pinnedProjects, [projectId], pinned) })),
      setProjectsHidden: (projectIds, hidden) =>
        set((s) => ({ hiddenProjects: withIds(s.hiddenProjects, projectIds, hidden) })),
      setActivityInFolded: (activityInFolded) => set({ activityInFolded }),
      forgetProject: (projectId) =>
        set((s) => {
          return {
            folded: Object.fromEntries(Object.entries(s.folded).filter(([id]) => id !== projectId)),
            pinnedProjects: withIds(s.pinnedProjects, [projectId], false),
            hiddenProjects: withIds(s.hiddenProjects, [projectId], false),
          };
        }),
      convertProjectFilter: (workerId, filter, projectIds) =>
        set((s) => {
          if (s.convertedFilters.includes(workerId)) return s;
          const convertedFilters = [...s.convertedFilters, workerId];
          if (!projectIds.some((id) => filter.has(id))) return { convertedFilters };
          const left = projectIds.filter((id) => !filter.has(id));
          return { convertedFilters, hiddenProjects: withIds(s.hiddenProjects, left, true) };
        }),
    }),
    { name: 'mf:sidebar-prefs', version: 1 },
  ),
);

export function showProject(projectId: string): void {
  const { hiddenProjects, setProjectsHidden } = useSidebarPrefs.getState();
  if (hiddenProjects.includes(projectId)) setProjectsHidden([projectId], false);
}
