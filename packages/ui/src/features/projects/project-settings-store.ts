import { create } from 'zustand';

export type SettingsTab = 'general' | 'members' | 'workers' | 'bots';

interface ProjectSettingsState {
  /** The project whose settings page is open. */
  projectId?: string;
  tab: SettingsTab;
  botKey?: string;
  showBot: (projectId: string, botKey: string) => void;
  guard?: (next: () => void) => void;

  /** Without an explicit tab, reopen the last one. */
  open: (projectId: string, tab?: SettingsTab) => void;
  /** Closes the page, or only `projectId`'s when one is named. */
  close: (projectId?: string) => void;
}

export const useProjectSettings = create<ProjectSettingsState>((set) => ({
  tab: 'general',
  showBot: (projectId, botKey) => set({ projectId, botKey, tab: 'bots' }),
  open: (projectId, tab) =>
    set((s) => ({
      projectId,
      botKey: undefined,
      tab: tab ?? s.tab,
    })),
  close: (projectId) =>
    set((s) => (projectId && s.projectId !== projectId ? s : { projectId: undefined, botKey: undefined })),
}));
