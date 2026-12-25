import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardedStorage } from '@/lib/guarded-storage';

import { isWorkspace } from '@/lib/daemon/workspace';

export const RECENT_DIRECTORIES_MAX = 5;

interface RecentDirectoriesState {
  paths: string[];
  workers: Record<string, string[]>;
  /** Record a picked directory: dedupes and moves it to the front, capped at MAX. */
  addRecent: (path: string, workerId?: string) => void;
}

export const useRecentDirectories = create<RecentDirectoriesState>()(
  persist(
    (set) => ({
      paths: [],
      workers: {},
      addRecent: (path, workerId = 'local') =>
        set((state) => {
          const trimmed = path.trim();
          if (!trimmed || isWorkspace(workerId)) return state;
          const local = workerId === 'local';
          const paths = local ? state.paths : (state.workers[workerId] ?? []);
          const next = [trimmed, ...paths.filter((p) => p !== trimmed)].slice(0, RECENT_DIRECTORIES_MAX);
          return local ? { paths: next } : { workers: { ...state.workers, [workerId]: next } };
        }),
    }),
    {
      name: 'mf:recent-directories',
      version: 1,
      storage: guardedStorage(),
      migrate: () => ({ paths: [], workers: {} }),
    },
  ),
);
