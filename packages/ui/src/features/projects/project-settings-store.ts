import { create } from 'zustand';

export type SettingsTab = 'general' | 'members' | 'workers' | 'bots';

interface ProjectSettingsState {
  /** The project whose settings page is open. */
  projectId?: string;
  tab: SettingsTab;
  /** Opens the page on `tab`. Otherwise keep the last tab. */
  open: (projectId: string, tab?: SettingsTab) => void;
  /** Closes the page, or only `projectId`'s when one is named. */
  close: (projectId?: string) => void;
}

export const useProjectSettings = create<ProjectSettingsState>((set) => ({
  tab: 'general',
  open: (projectId, tab) =>
    set((s) => ({
      projectId,
      tab: tab ?? s.tab,
    })),
  close: (projectId) => set((s) => (projectId && s.projectId !== projectId ? s : { projectId: undefined })),
}));
