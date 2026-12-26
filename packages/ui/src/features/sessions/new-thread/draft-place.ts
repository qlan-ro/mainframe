/** Where a draft would run, as far as its captures and annotations care. */
import { useProjectsStore } from '@/store/projects';
import { scope } from '@/features/chat/outbox/scope';
import { draftGeneration } from './draft-generation';
import { getDraftConfig, type DraftCfg } from '../runtime/draft-config';

export type DraftPlace = Pick<DraftCfg, 'projectId' | 'boundProjectPath' | 'worktreePath' | 'pendingWorktree'>;

const projectPath = (id: DraftPlace['projectId']) =>
  useProjectsStore.getState().projects.find((project) => project.id === id)?.path;

/** A draft with no folder picked runs in its project's own. */
export const folderOf = ({ projectId, boundProjectPath }: DraftPlace) => boundProjectPath ?? projectPath(projectId);

/** A branch checked out in place, a temporary session and a worktree's new name leave the files where they are. */
export function samePlace(a: DraftPlace, b: DraftPlace): boolean {
  return (
    a.projectId === b.projectId &&
    folderOf(a) === folderOf(b) &&
    (a.worktreePath ?? null) === (b.worktreePath ?? null) &&
    (a.pendingWorktree == null) === (b.pendingWorktree == null)
  );
}

export function placeName(setup: DraftCfg): string | undefined {
  if (setup.worktreePath) return setup.branchName ?? setup.worktreePath.split(/[\\/]/).pop();
  if (setup.boundProjectPath) return setup.boundProjectPath.split(/[\\/]/).filter(Boolean).pop();
  return useProjectsStore.getState().projects.find(({ id }) => id === setup.projectId)?.name;
}

export function draftPlace(thread: string) {
  const { account, worker, cloud, database } = scope(thread);
  const setup = getDraftConfig(thread);
  return {
    account,
    worker,
    cloud,
    database,
    thread,
    generation: draftGeneration(thread),
    project: setup?.projectId,
    folder: setup && folderOf(setup),
    worktree: setup?.worktreePath,
    pending: setup?.pendingWorktree,
    inputs: setup?.inputFolders,
    temporary: setup && !!setup.temporary,
  };
}

export function watchPlace(thread: string) {
  const before = JSON.stringify(draftPlace(thread));
  return () => JSON.stringify(draftPlace(thread)) === before;
}
