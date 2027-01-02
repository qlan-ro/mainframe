import { movePendingNotes } from '@/features/editor/inline-comments/pending-notes-store';
import { chosenFileFor, useFileReferences, type ChosenFile } from '@/features/chat/file-reference/file-reference-store';
import {
  boundSummary,
  putBound,
  takeBound,
  type BoundContent,
} from '@/features/chat/composer/draft-content/bound-content';
import { settlePicks } from '@/features/chat/composer/draft-content/open-picks';
import { watchOwner } from '@/features/chat/outbox/scope';
import { mfToast } from '@/lib/toast';
import { chatControllerRegistry } from '../runtime/chat-controller-registry';
import { getDraftConfig, patchDraftConfig, setDraftConfig, type DraftCfg } from '../runtime/draft-config';
import { abandonCreateForLocal, isCreatePending } from '../runtime/new-thread-coordinator';
import { useNewThreadReady } from '../runtime/new-thread-ready-store';
import { draftGeneration, startDraftGeneration } from './draft-generation';
import { placeName, samePlace, watchPlace, type DraftPlace } from './draft-place';
import { rescopeNewThreadDraft } from './reset-new-thread-draft';
import { forgetUnplacedChoice } from './unplaced-draft';

/** Long enough to read and reach. */
const UNDO_MS = 12_000;

/** The last Undo offered for each draft. A later step that removes nothing keeps it good. */
const offers = new Map<string, { current: () => boolean }>();

function watchDraft(threadId: string): () => boolean {
  const generation = draftGeneration(threadId);
  const configured = getDraftConfig(threadId);
  const samePlaceStill = watchPlace(threadId);
  return () => draftGeneration(threadId) === generation && (!configured || samePlaceStill());
}

export function moveDraft(
  threadId: string,
  from: DraftCfg | undefined,
  to: DraftPlace | undefined,
  apply: () => void,
): void {
  if (!from) return apply();
  const offer = offers.get(threadId);
  const standing = offer?.current() ? offer : undefined;
  const keepOffer = () => {
    if (standing) standing.current = watchDraft(threadId);
  };
  if (to && samePlace(from, to)) {
    apply();
    movePendingNotes(threadId, from, getDraftConfig(threadId));
    keepOffer();
    return;
  }
  settlePicks(threadId);
  const bound = takeBound(threadId, from);
  const file = chosenFileFor(threadId);
  useFileReferences.getState().clear(threadId);
  startDraftGeneration(threadId);
  apply();
  if (!sayRemoved(threadId, bound, from, file)) keepOffer();
}

/** Says what stayed behind in `from`, and offers to go back there with it. False when nothing did. */
export function sayRemoved(threadId: string, bound: BoundContent, from: DraftCfg, file?: ChosenFile): boolean {
  const owner = watchOwner();
  const here = getDraftConfig(threadId);
  const offer = { current: watchDraft(threadId) };
  const offered = announceRemoved(
    bound,
    placeName(from),
    () => {
      if (
        !owner() ||
        !offer.current() ||
        isCreatePending(threadId) ||
        chatControllerRegistry.get(threadId)?.hasRemoteId()
      ) {
        mfToast.info('Nothing to undo', { description: 'That draft was sent or closed.' });
        return;
      }
      offers.delete(threadId);
      moveDraft(threadId, getDraftConfig(threadId), from, () => applySetup(threadId, from));
      putBound(threadId, bound);
      if (file) useFileReferences.getState().choose(threadId, file);
    },
    file,
    !!(from.task || from.taskKey) && from.projectId !== here?.projectId,
  );
  if (offered) offers.set(threadId, offer);
  return offered;
}

export function announceRemoved(
  bound: BoundContent,
  place: string | undefined,
  undo: () => void,
  file?: ChosenFile,
  task = false,
): boolean {
  const summary = boundSummary(bound, file ? 1 : 0, task);
  if (summary === '') return false;
  mfToast.info('Draft changed', {
    description: `Removed ${summary}${place ? ` from ${place}` : ''}`,
    duration: UNDO_MS,
    action: { label: 'Undo', onClick: undo },
  });
  return true;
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
  forgetUnplacedChoice(threadId);
  setDraftConfig(threadId, setup);
  // Also ends an initialization still on its way for the other project.
  useNewThreadReady.getState().beginReadyReplacement(threadId);
}
