/**
 * How the sidebar shows projects: folds, pins, hidden projects and whether a
 * folded project shows its activity. Project ids are unique across workers, so
 * one list serves them all, and a choice about a project that several workers
 * have is stored under each of its ids.
 */
import type { ProjectPlace } from '@qlan-ro/mainframe-client-core/api/projects';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardedStorage } from '@/lib/guarded-storage';

interface SidebarPrefsState {
  /** Only what the person chose; a project with no entry takes the sidebar's default. */
  folded: Readonly<Record<string, boolean>>;
  pinnedProjects: readonly string[];
  /** Named by what is hidden, so a new project shows. */
  hiddenProjects: readonly string[];
  activityInFolded: boolean;
  /** Workers whose old project filter became hidden projects. */
  convertedFilters: readonly string[];
  /** Every id of a project that more than one worker has, by each of them. The first is its oldest place. */
  families: Readonly<Record<string, readonly string[]>>;
  /** Where each project stands on its worker, as far as this window knows, by `placeKey`. */
  onWorkers: Readonly<Record<string, Required<ProjectPlace>>>;
  workerSaid: (places: SidebarPrefsState['onWorkers']) => void;
  /** Takes over which ids are one project, and gives the ones that just joined the same choices. */
  joinProjects: (families: readonly (readonly string[])[]) => void;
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

type Choices = Pick<SidebarPrefsState, 'folded' | 'pinnedProjects' | 'hiddenProjects'>;

/** A pin on any of them counts. Hidden and folded follow the first one, where the person first saw the project. */
function shareChoices(choices: Choices, family: readonly string[]): Choices {
  const [first = ''] = family;
  const folded = family.map((id) => choices.folded[id]).find((value) => value !== undefined);
  return {
    folded:
      folded === undefined
        ? choices.folded
        : { ...choices.folded, ...Object.fromEntries(family.map((id) => [id, folded])) },
    pinnedProjects: family.some((id) => choices.pinnedProjects.includes(id))
      ? [...choices.pinnedProjects, ...family.filter((id) => !choices.pinnedProjects.includes(id))]
      : choices.pinnedProjects,
    hiddenProjects: withIds(choices.hiddenProjects, family, choices.hiddenProjects.includes(first)),
  };
}

const idsOf = (s: Pick<SidebarPrefsState, 'families'>, projectIds: readonly string[]) => [
  ...new Set(projectIds.flatMap((id) => s.families[id] ?? [id])),
];

export const useSidebarPrefs = create<SidebarPrefsState>()(
  persist(
    (set) => ({
      folded: {},
      pinnedProjects: [],
      hiddenProjects: [],
      activityInFolded: true,
      convertedFilters: [],
      families: {},
      onWorkers: {},
      workerSaid: (places) => set((s) => ({ onWorkers: { ...s.onWorkers, ...places } })),
      joinProjects: (next) =>
        set((s) => {
          const families = Object.fromEntries(next.flatMap((family) => family.map((id) => [id, family])));
          if (JSON.stringify(families) === JSON.stringify(s.families)) return s;
          const joined = next.filter((family) => JSON.stringify(s.families[family[0]!]) !== JSON.stringify(family));
          return { families, ...joined.reduce<Choices>(shareChoices, s) };
        }),
      setFolded: (projectId, folded) =>
        set((s) => ({
          folded: { ...s.folded, ...Object.fromEntries(idsOf(s, [projectId]).map((id) => [id, folded])) },
        })),
      setProjectPinned: (projectId, pinned) =>
        set((s) => ({ pinnedProjects: withIds(s.pinnedProjects, idsOf(s, [projectId]), pinned) })),
      setProjectsHidden: (projectIds, hidden) =>
        set((s) => ({ hiddenProjects: withIds(s.hiddenProjects, idsOf(s, projectIds), hidden) })),
      setActivityInFolded: (activityInFolded) => set({ activityInFolded }),
      forgetProject: (projectId) =>
        set((s) => {
          return {
            folded: Object.fromEntries(Object.entries(s.folded).filter(([id]) => id !== projectId)),
            pinnedProjects: withIds(s.pinnedProjects, [projectId], false),
            hiddenProjects: withIds(s.hiddenProjects, [projectId], false),
            onWorkers: Object.fromEntries(
              Object.entries(s.onWorkers).filter(([key]) => !key.endsWith('\n' + projectId)),
            ),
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
    { name: 'mf:sidebar-prefs', version: 1, storage: guardedStorage() },
  ),
);

export function showProject(projectId: string): void {
  const { hiddenProjects, setProjectsHidden } = useSidebarPrefs.getState();
  if (hiddenProjects.includes(projectId)) setProjectsHidden([projectId], false);
}
