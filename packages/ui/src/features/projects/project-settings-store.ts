import { create } from 'zustand';

export type SettingsTab = 'general' | 'members' | 'workers' | 'bots';

interface ProjectSettingsState {
  /** The project whose settings page is open. */
  projectId?: string;
  tab: SettingsTab;
  /** Someone asked for the coordinator's own settings, and the Bots tab hasn't shown them yet. */
  coordinatorAsked: boolean;
  botKey?: string;
  showBot: (projectId: string, botKey: string) => void;
  guard?: (next: () => void) => void;

  /** Opens the page on `tab`. Without one, an open page stays where it is and a new one starts on General. */
  open: (projectId: string, tab?: SettingsTab) => void;
  openCoordinator: (projectId: string) => void;
  coordinatorShown: () => void;
  /** Closes the page, or only `projectId`'s when one is named. */
  close: (projectId?: string) => void;
}

export const useProjectSettings = create<ProjectSettingsState>((set) => ({
  tab: 'general',
  coordinatorAsked: false,
  showBot: (projectId, botKey) => set({ projectId, botKey, tab: 'bots', coordinatorAsked: false }),
  open: (projectId, tab) =>
    set((s) => ({
      projectId,
      botKey: undefined,
      tab: tab ?? (s.projectId === projectId ? s.tab : 'general'),
      coordinatorAsked: false,
    })),
  openCoordinator: (projectId) => set({ projectId, tab: 'bots', botKey: undefined, coordinatorAsked: true }),
  coordinatorShown: () => set({ coordinatorAsked: false }),
  close: (projectId) =>
    set((s) =>
      projectId && s.projectId !== projectId ? s : { projectId: undefined, botKey: undefined, coordinatorAsked: false },
    ),
}));
