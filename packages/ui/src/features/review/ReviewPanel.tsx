import { useEffect, useMemo, useState } from 'react';
// Fixed-width columns as in v1 — resizable panels land with the review
// surface port.
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useOverlaysStore } from '@/store/overlays';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { useActiveThreadId } from '@/features/chat/runtime/use-active-thread-id';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { MfErrorBoundary } from '@/features/shared/MfErrorBoundary';
import { ReviewFileTree } from './ReviewFileTree';
import { ReviewDiffPane } from './ReviewDiffPane';
import { ReviewCommitRail } from './ReviewCommitRail';
import { ReviewNotesBar } from './ReviewNotesBar';
import { ReviewPanelHeader } from './ReviewPanelHeader';
import { noteSessionKey } from '@/features/editor/inline-comments/pending-notes-store';
import { DEFAULT_SCOPE } from './review-scope-view';
import { useReviewCommit } from './use-review-commit';
import { useReviewNotes } from './use-review-notes';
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
  const notesSession = noteSessionKey(useActiveThreadId(), projectId);

  const [scope, setScope] = useState<ChangeScope>(DEFAULT_SCOPE);
  const {
    files,
    totalAdditions,
    totalDeletions,
    branch,
    baseBranch,
    mergeBase,
    treeState,
    activeOperation,
    pending,
    error: loadError,
    refetch,
  } = useWorkingChanges({ port, projectId, chatId, draftFolder, scope, enabled: reviewOpen, noProject });

  const notes = useReviewNotes({ files, open: reviewOpen });

  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const { viewed, viewedCount, toggleViewed, clearViewed } = useViewedFiles(files);
  const [message, setMessage] = useState('');
  const { commit, continueRebase, ...attempt } = useReviewCommit({
    session: notesSession,
    open: reviewOpen,
    port,
    projectId,
    chatId,
    draftFolder,
  });

  // Reset transient state whenever the panel (re)opens or its session changes. The scope is
  // one of them by design: it is never persisted, so every open starts on Uncommitted.
  useEffect(() => {
    if (!reviewOpen) return;
    setScope(DEFAULT_SCOPE);
    setSelectedFile(null);
    clearViewed();
    setMessage('');
  }, [reviewOpen, notesSession, clearViewed]);

  const selected = useMemo(() => files.find((f) => f.path === selectedFile), [files, selectedFile]);

  // Auto-select the first file once the changed-file set loads (parity with the prototype, which
  // opens on the first diff rather than an empty prompt), and when the selected one leaves it.
  useEffect(() => {
    if (reviewOpen && !selected && files.length > 0) setSelectedFile(files[0]!.path);
  }, [reviewOpen, files, selected]);

  const rebasing = activeOperation === 'rebase';
  const comparisonWaits = rebasing && scope === 'branch';
  const fileCount = pending || loadError || comparisonWaits ? null : files.length;

  function handleClose() {
    setReviewOpen(false);
  }

  // Each scope reports a different file set, so a selection made in one has no
  // meaning in the next; clearing it re-arms the auto-select above.
  function handleScopeChange(next: ChangeScope) {
    setScope(next);
    setSelectedFile(null);
  }

  function openInWorkspace() {
    if (!selectedFile) return;
    emitSurfaceIntent({ type: 'open-file', path: selectedFile });
    handleClose();
  }

  function handleSubmit() {
    if (treeState === undefined) return;
    if (rebasing) return continueRebase(treeState);
    const totalLines = (totalAdditions ?? 0) + (totalDeletions ?? 0);
    commit(message.trim(), treeState, { fileCount: files.length, totalLines });
  }

  return (
    <Dialog open={reviewOpen} onOpenChange={(o) => !o && handleClose()}>
      <DialogContent
        data-testid="review-modal"
        showCloseButton={false}
        resizeKey="review"
        // Escape in a note closes the note, not the review.
        onEscapeKeyDown={(e) => {
          if (e.target instanceof Element && e.target.closest('[data-note-editor]')) e.preventDefault();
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
          totalAdditions={totalAdditions}
          totalDeletions={totalDeletions}
          viewedCount={viewedCount}
          onClose={handleClose}
        />

        <div className="flex min-h-0 flex-1">
          <div className="w-[264px] shrink-0 @max-[1000px]/review:w-[190px] border-r border-border bg-card">
            <ReviewFileTree
              files={files}
              selectedFile={selectedFile}
              onSelectFile={setSelectedFile}
              viewedFiles={viewed}
              loading={pending}
              failed={loadError}
              comparisonWaits={comparisonWaits}
              onRetry={refetch}
            />
          </div>

          <div className="min-w-0 flex-1">
            <MfErrorBoundary
              part={selectedFile ?? 'the changes'}
              file
              resetKey={JSON.stringify([notesSession, scope, selectedFile])}
            >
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
                onToggleViewed={() => selected && toggleViewed(selected)}
                onOpenInWorkspace={openInWorkspace}
              />
            </MfErrorBoundary>
          </div>

          {scope === 'uncommitted' && (
            <ReviewCommitRail
              fileCount={fileCount}
              unviewedCount={files.length - viewedCount}
              ready={treeState !== undefined}
              activeOperation={activeOperation}
              message={message}
              onMessageChange={setMessage}
              onSubmit={handleSubmit}
              onCancel={handleClose}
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
