/** Where a draft would run, as far as its captures and annotations care. */
import { useProjectsStore } from '@/store/projects';
import { belongs, scope } from '@/features/chat/outbox/scope';
import { chatControllerRegistry } from '../runtime/chat-controller-registry';
import { draftGeneration } from './draft-generation';
import { getDraftConfig, type DraftCfg } from '../runtime/draft-config';

export type DraftPlace = Pick<DraftCfg, 'projectId' | 'boundProjectPath' | 'worktreePath' | 'pendingWorktree'>;

const projectPath = (id: DraftPlace['projectId']) =>
  useProjectsStore.getState().projects.find((project) => project.id === id)?.path;

/** A draft with no folder picked runs in its project's own. */
export const folderOf = ({ projectId, boundProjectPath }: DraftPlace) => boundProjectPath ?? projectPath(projectId);

/** What the new worktree's form showed for the folder the draft runs in; a form for another folder says nothing. */
export function contentsHere(draft: DraftCfg): DraftCfg['worktreeContents'] {
  const shown = draft.worktreeContents;
  const here =
    shown?.projectId === draft.projectId &&
    folderOf({ projectId: shown.projectId, boundProjectPath: shown.folder }) === folderOf(draft);
  return here ? shown : undefined;
}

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

export function draftPlace(thread: string, knownSession?: string) {
  const { account, worker, database } = scope(thread);
  const controller = chatControllerRegistry.get(thread);
  const chat = controller?.getState?.().chatConfig;
  const setup = getDraftConfig(thread);
  return {
    account,
    worker,
    database,
    thread,
    generation: draftGeneration(thread),
    session: controller?.hasRemoteId?.() ? controller.getDaemonId?.() : knownSession,
    project: setup?.projectId ?? chat?.projectId,
    folder: setup ? folderOf(setup) : chat?.boundProjectPath,
    worktree: setup?.worktreePath ?? chat?.worktreePath,
    pending: setup?.pendingWorktree,
    inputs: setup?.inputFolders,
    temporary: setup ? !!setup.temporary : chat?.temporary,
  };
}

export function watchPlace(thread: string, knownSession?: string) {
  const before = draftPlace(thread, knownSession);
  const fields = Object.keys(before) as (keyof typeof before)[];
  return () => {
    const after = draftPlace(thread, knownSession);
    // An offloaded session can finish loading its fixed checkout while Edit reads its files.
    if (!belongs(before, after)) return false;
    return fields.every(
      (key) =>
        key === 'database' ||
        (knownSession &&
          before[key] === undefined &&
          before.project === undefined &&
          !getDraftConfig(thread) &&
          ['project', 'folder', 'worktree', 'temporary'].includes(key)) ||
        JSON.stringify(before[key]) === JSON.stringify(after[key]),
    );
  };
}

/** Like `watchPlace`, but still the same message box once the draft became a session or the session was unloaded. */
export function watchBox(thread: string) {
  const before = draftPlace(thread);
  const here = watchPlace(thread);
  return () => {
    if (here()) return true;
    const after = draftPlace(thread);
    const { session } = before;
    const started = !session && !!after.session;
    const unloaded = !!session && (after.session ?? session) === session && after.project === undefined;
    return (
      (started || unloaded) &&
      !getDraftConfig(thread) &&
      belongs(before, after) &&
      before.generation === after.generation &&
      (after.project === undefined || before.project === after.project)
    );
  };
}
