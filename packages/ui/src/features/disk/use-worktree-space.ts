import { useCallback, useEffect, useState } from 'react';
import type { WorktreeSpace } from '@qlan-ro/mainframe-types';
import { readWorktreeSpace } from '@/lib/api/disk';

const ASK_AGAIN_MS = 1500;

interface Space {
  worktrees: WorktreeSpace[] | null;
  measuring: boolean;
  failed: boolean;
}

const LOADING: Space = { worktrees: null, measuring: true, failed: false };

interface Options {
  /** Reads the folders again instead of taking an answer from minutes ago. */
  fresh?: boolean;
  /** Asks nothing while false. */
  active?: boolean;
}

/** The worker's worktrees and what they take. Asks again until the folders are read. */
export function useWorktreeSpace(port: number, { fresh = false, active = true }: Options = {}) {
  const [space, set] = useState(LOADING);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout>;
    let live = true;
    const ask = async (again: boolean) => {
      const report = await readWorktreeSpace(port, again).catch((error: unknown) => {
        console.warn('[disk]', error);
        return null;
      });
      if (!live) return;
      const measuring = report?.measuring ?? false;
      set(({ worktrees }) => {
        const known = report?.worktrees ?? worktrees;
        return { worktrees: known, measuring, failed: !measuring && report?.worktrees == null };
      });
      if (measuring) timer = setTimeout(() => void ask(false), ASK_AGAIN_MS);
    };
    void ask(fresh);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [port, fresh, active, round]);
  const reload = useCallback(() => {
    set(LOADING);
    setRound((n) => n + 1);
  }, []);
  return { ...space, reload };
}
