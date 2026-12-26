import { create } from 'zustand';
import type { SetupAdvisorReport } from '@qlan-ro/mainframe-types';
import { getAutomationRecommendations } from '@/lib/api/setup-advisor';

let _loadSeq = 0;

interface SetupAdvisorState {
  report: SetupAdvisorReport | null;
  reportProjectId: string | null;
  loading: boolean;
  error: string | null;
  copiedByProject: Record<string, Set<string>>;
  load: (projectId: string) => Promise<void>;
  clearForProjectSwitch: () => void;
  markCopied: (projectId: string, recId: string) => void;
}

export const useSetupAdvisorStore = create<SetupAdvisorState>((set) => ({
  report: null,
  reportProjectId: null,
  loading: false,
  error: null,
  copiedByProject: {},

  load: async (projectId) => {
    const seq = ++_loadSeq;
    set({ loading: true, error: null });
    try {
      const report = await getAutomationRecommendations(projectId);
      if (seq !== _loadSeq) return;
      set({ report, reportProjectId: projectId, loading: false, error: null });
    } catch (err) {
      if (seq !== _loadSeq) return;
      set({ loading: false, error: err instanceof Error ? err.message : 'Could not analyze this project' });
    }
  },

  clearForProjectSwitch: () => set({ report: null, reportProjectId: null }),

  markCopied: (projectId, recId) =>
    set((state) => {
      const existing = state.copiedByProject[projectId] ?? new Set<string>();
      const next = new Set(existing);
      next.add(recId);
      return { copiedByProject: { ...state.copiedByProject, [projectId]: next } };
    }),
}));
