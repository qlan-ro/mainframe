import { movePendingNotes } from '@/features/editor/inline-comments/pending-notes-store';
import { chosenFileFor, useFileReferences, type ChosenFile } from '@/features/chat/file-reference/file-reference-store';
import {
  boundSummary,
  putBound,
  takeBound,
  type BoundContent,
} from '@/features/chat/composer/draft-content/bound-content';
import { watchOwner } from '@/features/chat/outbox/scope';
import { mfToast } from '@/lib/toast';
import { chatControllerRegistry } from '../runtime/chat-controller-registry';
import { getDraftConfig, patchDraftConfig, setDraftConfig, type DraftCfg } from '../runtime/draft-config';
import { abandonCreateForLocal, isCreatePending } from '../runtime/new-thread-coordinator';
import { useNewThreadReady } from '../runtime/new-thread-ready-store';
import { draftGeneration, startDraftGeneration } from './draft-generation';
import { placeName, samePlace, watchPlace, type DraftPlace } from './draft-place';
import { rescopeNewThreadDraft } from './reset-new-thread-draft';

/** Long enough to read and reach. */
const UNDO_MS = 12_000;

export function moveDraft(
  threadId: string,
  from: DraftCfg | undefined,
  to: DraftPlace | undefined,
  apply: () => void,
): void {
  if (!from) return apply();
  if (to && samePlace(from, to)) {
    apply();
    movePendingNotes(threadId, from, getDraftConfig(threadId));
    return;
  }
  const bound = takeBound(threadId, from);
  const file = chosenFileFor(threadId);
  useFileReferences.getState().clear(threadId);
  startDraftGeneration(threadId);
  apply();
  sayRemoved(threadId, bound, from, file);
}

/** Says what stayed behind in `from`, and offers to go back there with it. */
export function sayRemoved(threadId: string, bound: BoundContent, from: DraftCfg, file?: ChosenFile): void {
  const owner = watchOwner();
  const generation = draftGeneration(threadId);
  const here = getDraftConfig(threadId);
  const currentPlace = watchPlace(threadId);
  announceRemoved(
    bound,
    placeName(from),
    () => {
      const gone = !owner() || draftGeneration(threadId) !== generation || (here && !currentPlace());
      if (gone || isCreatePending(threadId) || chatControllerRegistry.get(threadId)?.hasRemoteId()) {
        mfToast.info('Nothing to undo', { description: 'That draft was sent or closed.' });
        return;
      }
      moveDraft(threadId, getDraftConfig(threadId), from, () => applySetup(threadId, from));
      putBound(threadId, bound);
      if (file) useFileReferences.getState().choose(threadId, file);
    },
    file,
    !!(from.task || from.taskKey) && from.projectId !== here?.projectId,
  );
}

export function announceRemoved(
  bound: BoundContent,
  place: string | undefined,
  undo: () => void,
  file?: ChosenFile,
  task = false,
): void {
  const summary = boundSummary(bound, file ? 1 : 0, task);
  if (summary === '') return;
  mfToast.info('Draft changed', {
    description: `Removed ${summary}${place ? ` from ${place}` : ''}`,
    duration: UNDO_MS,
    action: { label: 'Undo', onClick: undo },
  });
}

/** Puts a draft back where it was; in the same project, everything else chosen since stays. */
export function applySetup(threadId: string, setup: DraftCfg): void {
  if (getDraftConfig(threadId)?.projectId === setup.projectId) {
    const { boundProjectPath, inputFolders, worktreePath, branchName, pendingWorktree, temporary } = setup;
    abandonCreateForLocal(threadId);
    patchDraftConfig(threadId, {
      boundProjectPath,
      inputFolders,
      worktreePath,
      branchName,
      pendingWorktree,
      temporary,
    });
    return;
  }
  rescopeNewThreadDraft(threadId);
  setDraftConfig(threadId, setup);
  // Also ends an initialization still on its way for the other project.
  useNewThreadReady.getState().beginReadyReplacement(threadId);
}
