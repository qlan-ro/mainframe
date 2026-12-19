/**
 * The branch each project folder's checkout is on, shared by the branch picker
 * above a new session's composer and the empty state's "Local checkout on …"
 * (K7, K11), so a checkout from one shows in the other.
 */
import { useCallback, useEffect } from 'react';
import { create } from 'zustand';
import { getGitBranch } from '@/lib/api/git';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';

interface ProjectBranchesState {
  /** null: not a repository, detached, or the read failed. */
  byProject: Readonly<Record<string, string | null>>;
}

export const useProjectBranches = create<ProjectBranchesState>(() => ({ byProject: {} }));

/** The newest read of a project folder; an older answer is dropped. */
const newest = new Map<string, object>();

export function projectBranchKey(projectId: string, folder?: string | null): string {
  return folder ? `${projectId}\0${folder}` : projectId;
}

export function resetProjectBranches(): void {
  newest.clear();
  useProjectBranches.setState({ byProject: {} });
}

export function setProjectBranch(projectId: string, branch: string | null, folder?: string | null): void {
  const key = projectBranchKey(projectId, folder);
  newest.delete(key);
  useProjectBranches.setState((s) => ({ byProject: { ...s.byProject, [key]: branch } }));
}

async function read(
  port: number,
  projectId: string,
  cacheFolder?: string | null,
  requestFolder?: string,
): Promise<void> {
  const key = projectBranchKey(projectId, cacheFolder);
  const daemonId = getActiveDaemon().id;
  const token = {};
  newest.set(key, token);
  const call =
    requestFolder !== undefined
      ? getGitBranch(port, projectId, { folder: requestFolder })
      : getGitBranch(port, projectId);
  const branch = await call.then(
    (result) => result.branch ?? null,
    (error: unknown) => {
      console.warn('[project-branches] branch read failed', { error });
      return null;
    },
  );
  if (newest.get(key) === token && getActiveDaemon().id === daemonId) {
    setProjectBranch(projectId, branch, cacheFolder);
  }
}

/** `branch` is undefined until it is known. Keyed by `(projectId, cacheFolder)`. */
export function useProjectBranch(
  port: number,
  projectId: string | null,
  cacheFolder?: string | null,
  requestFolder?: string,
): { branch?: string | null; reload: () => void } {
  const key = projectId == null ? null : projectBranchKey(projectId, cacheFolder);
  const branch = useProjectBranches((s) => (key == null ? undefined : s.byProject[key]));
  const reload = useCallback(() => {
    if (projectId != null) void read(port, projectId, cacheFolder, requestFolder);
  }, [port, projectId, cacheFolder, requestFolder]);
  useEffect(reload, [reload]);
  return { branch, reload };
}
