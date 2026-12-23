import { create } from 'zustand';

interface ProjectSettingsState {
  /** The project whose settings are open. */
  projectId?: string;
  /** The tab to open on; Instructions when absent. */
  tab?: string;
  open: (projectId: string, tab?: string) => void;
  close: () => void;
}

export const useProjectSettings = create<ProjectSettingsState>((set) => ({
  open: (projectId, tab) => set({ projectId, tab }),
  close: () => set({ projectId: undefined, tab: undefined }),
}));
