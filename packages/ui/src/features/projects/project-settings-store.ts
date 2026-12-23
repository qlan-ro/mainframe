import { create } from 'zustand';

export type SettingsTab = 'general' | 'members' | 'workers' | 'bots';

interface ProjectSettingsState {
  /** The project whose settings page is open. */
  projectId?: string;
  tab: SettingsTab;
  /** Someone asked for the coordinator's own settings, and the Bots tab hasn't shown them yet. */
  coordinatorAsked: boolean;
  /** Someone asked to share a bot as a template, and the Bots tab hasn't opened that dialog yet. */
  templateAsked: boolean;
  /** Opens the page on `tab`. Without one, an open page stays where it is and a new one starts on General. */
  open: (projectId: string, tab?: SettingsTab) => void;
  openCoordinator: (projectId: string) => void;
  coordinatorShown: () => void;
  shareTemplate: (projectId: string) => void;
  templateShown: () => void;
  /** Closes the page, or only `projectId`'s when one is named. */
  close: (projectId?: string) => void;
}

export const useProjectSettings = create<ProjectSettingsState>((set) => ({
  tab: 'general',
  coordinatorAsked: false,
  templateAsked: false,
  open: (projectId, tab) =>
    set((s) => ({
      projectId,
      tab: tab ?? (s.projectId === projectId ? s.tab : 'general'),
      coordinatorAsked: false,
      templateAsked: false,
    })),
  openCoordinator: (projectId) => set({ projectId, tab: 'bots', coordinatorAsked: true }),
  coordinatorShown: () => set({ coordinatorAsked: false }),
  shareTemplate: (projectId) => set({ projectId, tab: 'bots', templateAsked: true }),
  templateShown: () => set({ templateAsked: false }),
  close: (projectId) => set((s) => (projectId && s.projectId !== projectId ? s : { projectId: undefined })),
}));
