import { useEffect, useState } from 'react';
// Fixed-width columns as in v1 — resizable panels land with the review
// surface port.
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useOverlaysStore } from '@/store/overlays';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { MfErrorBoundary } from '@/features/shared/MfErrorBoundary';
import { ReviewFileGroups, ReviewGroupPane } from './ReviewFileGroups';
import { ReviewFileTree } from './ReviewFileTree';
import { ReviewDiffPane } from './ReviewDiffPane';
import { ReviewCommitRail } from './ReviewCommitRail';
import { ReviewNotesBar } from './ReviewNotesBar';
import { ReviewPanelHeader } from './ReviewPanelHeader';
import { closeFindBar } from '@/features/editor/editor-tools';
import { useNoteSession } from '@/features/editor/inline-comments/use-file-notes';
import { DEFAULT_SCOPE } from './review-scope-view';
import { useCommitMessage } from './use-commit-message';
import { useReviewCommit } from './use-review-commit';
import { useReviewFiles } from './use-review-files';
import { useReviewNotes } from './use-review-notes';
import { useReviewSelection } from './use-review-selection';
import { useViewedFiles } from './use-viewed-files';
import { useWorkingChanges, type ChangeScope } from './use-working-changes';
import type { DiffSource } from './ReviewDiffView';

/**
 * Session diffs replay the session's own edits; the git scopes read the
 * working tree against HEAD, or against the merge base on `branch`.
 */
function diffSource(scope: ChangeScope, mergeBase: string | null, oldPath: string | undefined): DiffSource {
  if (scope === 'session') return { kind: 'session' };
  return { kind: 'git', base: scope === 'branch' ? (mergeBase ?? undefined) : undefined, oldPath };
}

export function ReviewPanel() {
  const reviewOpen = useOverlaysStore((s) => s.reviewOpen);
  const setReviewOpen = useOverlaysStore((s) => s.setReviewOpen);

  const port = useDaemonPort();
  const { projectId, chatId, draftFolder, noProject } = useActiveIdentity();
  const notesSession = useNoteSession();

  const [scope, setScope] = useState<ChangeScope>(DEFAULT_SCOPE);
  const changes = useWorkingChanges({
    port,
    projectId,
    chatId,
    draftFolder,
    scope,
    enabled: reviewOpen,
    noProject,
  });
  const {
    files,
    branch,
    baseBranch,
    mergeBase,
    treeState,
    activeOperation,
    pending,
    error: loadError,
    errorReason,
    refetch,
  } = changes;
  const review = useReviewFiles(changes, { port, projectId, chatId, draftFolder, scope });
  const { listed, moved, generated } = review;

  const notes = useReviewNotes({ files, open: reviewOpen });

  const { selectedFile, selected, group, selectFile, selectGroup, openGenerated, clearSelection } = useReviewSelection(
    review,
    reviewOpen,
  );
  const { viewed, viewedCount, toggleViewed } = useViewedFiles(notesSession, reviewOpen, listed);
  const { commit, commitAndPush, push, continueRebase, ...attempt } = useReviewCommit({
    session: notesSession,
    open: reviewOpen,
    port,
    projectId,
    chatId,
    draftFolder,
    onFinished: handleClose,
  });

  // Reset transient state whenever the panel (re)opens or its session changes. The scope is
  // one of them by design: it is never persisted, so every open starts on Uncommitted.
  useEffect(() => {
    if (!reviewOpen) return;
    setScope(DEFAULT_SCOPE);
    clearSelection();
  }, [reviewOpen, notesSession, clearSelection]);

  const nothingLeft = attempt.end !== null && files.length === 0;
  useEffect(() => {
    if (nothingLeft) clearSelection();
  }, [nothingLeft, clearSelection]);

  const rebasing = activeOperation === 'rebase';
  const comparisonWaits = rebasing && scope === 'branch';
  const fileCount = pending || loadError || comparisonWaits ? null : review.count;

  const written = useCommitMessage({
    session: notesSession,
    open: reviewOpen,
    wanted: Boolean(fileCount) && scope === 'uncommitted' && !activeOperation,
    port,
    projectId,
    chatId,
  });

  function handleClose() {
    setReviewOpen(false);
  }

  // Each scope reports a different file set, so a selection made in one has no
  // meaning in the next; clearing it re-arms the auto-select above.
  function handleScopeChange(next: ChangeScope) {
    setScope(next);
    clearSelection();
  }

  function openInWorkspace() {
    if (!selectedFile) return;
    emitSurfaceIntent({ type: 'open-file', path: selectedFile });
    handleClose();
  }

  function handleSubmit() {
    if (treeState === undefined) return;
    if (rebasing) return continueRebase(treeState);
    commit(written.message.trim(), treeState, review.count);
  }

  return (
    <Dialog open={reviewOpen} onOpenChange={(o) => !o && handleClose()}>
      <DialogContent
        data-testid="review-modal"
        showCloseButton={false}
        resizeKey="review"
        // Escape in a note or the find bar closes that, not the review.
        onEscapeKeyDown={(e) => {
          if (!(e.target instanceof Element)) return;
          if (e.target.closest('[data-note-editor]') || closeFindBar(e.target)) e.preventDefault();
        }}
        className="@container/review flex h-[86vh] max-h-[880px] w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-[1180px]"
      >
        <ReviewPanelHeader
          scope={scope}
          onScopeChange={handleScopeChange}
          branch={branch}
          baseBranch={baseBranch}
          mergeBase={mergeBase}
          fileCount={fileCount}
          totalAdditions={review.totalAdditions}
          totalDeletions={review.totalDeletions}
          viewedCount={viewedCount}
          toView={listed.length}
          onClose={handleClose}
        />

        <div className="flex min-h-0 flex-1">
          <div className="w-[264px] shrink-0 @max-[1000px]/review:w-[190px] border-r border-border bg-card">
            <ReviewFileTree
              files={listed}
              selectedFile={selectedFile}
              onSelectFile={selectFile}
              viewedFiles={viewed}
              loading={pending}
              failure={errorReason}
              comparisonWaits={comparisonWaits}
              onRetry={refetch}
              footer={
                moved.length + generated.length > 0 && (
                  <ReviewFileGroups moved={moved} generated={generated} selected={group} onSelect={selectGroup} />
                )
              }
            />
          </div>

          <div className="min-w-0 flex-1">
            <MfErrorBoundary
              part={selectedFile ?? 'the changes'}
              file
              resetKey={JSON.stringify([notesSession, scope, selectedFile])}
            >
              {group && !selectedFile ? (
                <ReviewGroupPane group={group} moved={moved} generated={generated} onOpenFile={openGenerated} />
              ) : (
                <ReviewDiffPane
                  port={port}
                  projectId={projectId ?? ''}
                  chatId={chatId}
                  draftFolder={draftFolder}
                  file={selectedFile}
                  source={diffSource(scope, mergeBase, selected?.oldPath)}
                  files={files}
                  additions={selected?.additions}
                  deletions={selected?.deletions}
                  viewed={selectedFile ? viewed.has(selectedFile) : false}
                  onToggleViewed={group ? undefined : () => selected && toggleViewed(selected)}
                  onOpenInWorkspace={openInWorkspace}
                />
              )}
            </MfErrorBoundary>
          </div>

          {scope === 'uncommitted' && (
            <ReviewCommitRail
              fileCount={fileCount}
              unviewedCount={listed.length - viewedCount}
              ready={treeState !== undefined}
              activeOperation={activeOperation}
              written={written}
              onSubmit={handleSubmit}
              onCommitAndPush={() =>
                treeState !== undefined && commitAndPush(written.message.trim(), treeState, review.count)
              }
              onPush={push}
              onClose={handleClose}
              {...attempt}
            />
          )}
        </div>

        <ReviewNotesBar
          onJump={(note) => {
            handleClose();
            emitSurfaceIntent({ type: 'open-file', path: note.filePath, line: note.startLine });
          }}
          files={fileCount === null ? null : files}
          notes={notes}
        />
      </DialogContent>
    </Dialog>
  );
}
