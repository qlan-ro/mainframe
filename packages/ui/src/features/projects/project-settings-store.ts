import { create } from 'zustand';

interface ProjectSettingsState {
  /** The project whose settings are open. */
  projectId?: string;
  open: (projectId: string) => void;
  close: () => void;
}

export const useProjectSettings = create<ProjectSettingsState>((set) => ({
  open: (projectId) => set({ projectId }),
  close: () => set({ projectId: undefined }),
}));
