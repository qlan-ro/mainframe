/**
 * ReviewPanel — Cmd+Shift+R modal for reviewing working-tree changes.
 *
 * Three columns mirroring the prototype ReviewModal (07-review.jsx): the
 * changed-file list (ReviewFileTree), the per-file diff with its toolbar
 * (ReviewDiffPane), and, in the Uncommitted scope, the commit composer
 * (ReviewCommitRail): a commit takes every uncommitted file. Comments stay on
 * their lines as notes, as in the Diff tab, until the bar along the bottom
 * (ReviewNotesBar) sends them all in one message.
 *
 * The header's scope switcher (Session · Uncommitted · Branch) is the modal's
 * only data-source control: it drives `useWorkingChanges`, which owns all three
 * fetches and one invalidation policy. Row clicks still select into this modal's
 * own diff pane; the workspace-diff route is the pane's "Open in workspace".
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
// Fixed-width columns as in v1 — resizable panels land with the review
// surface port.
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { useOverlaysStore } from '@/store/overlays';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { gitCommit } from '@/lib/api/git';
import { useActiveThreadId } from '@/features/chat/runtime/use-active-thread-id';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { ReviewFileTree } from './ReviewFileTree';
import { ReviewDiffPane } from './ReviewDiffPane';
import { ReviewCommitRail, type CommittedChanges } from './ReviewCommitRail';
import { ReviewNotesBar } from './ReviewNotesBar';
import { ReviewPanelHeader } from './ReviewPanelHeader';
import { reviewSessionKey } from './review-notes-store';
import { DEFAULT_SCOPE } from './review-scope-view';
import { announceTreeChange } from './use-tree-signals';
import { useReviewNotes } from './use-review-notes';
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
  const { projectId, chatId, worktreePath, projectPath, noProject } = useActiveIdentity();
  const draftFolder = chatId ? undefined : (worktreePath ?? projectPath);
  const notesSession = reviewSessionKey(useActiveThreadId(), projectId);

  const [scope, setScope] = useState<ChangeScope>(DEFAULT_SCOPE);
  const {
    files,
    totalAdditions,
    totalDeletions,
    branch,
    baseBranch,
    mergeBase,
    pending,
    error: loadError,
    refetch,
  } = useWorkingChanges({ port, projectId, chatId, draftFolder, scope, enabled: reviewOpen, noProject });

  const notes = useReviewNotes({
    session: notesSession,
    port,
    projectId,
    chatId,
    draftFolder,
    files,
    open: reviewOpen,
  });

  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [viewed, setViewed] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState('');
  const [committing, setCommitting] = useState(false);
  const [committed, setCommitted] = useState<CommittedChanges | null>(null);
  const [commitError, setCommitError] = useState<string | null>(null);

  // Reset transient state whenever the panel (re)opens. The scope is one of
  // them by design: it is never persisted, so every open starts on Uncommitted.
  useEffect(() => {
    if (!reviewOpen) return;
    setScope(DEFAULT_SCOPE);
    setSelectedFile(null);
    setViewed(new Set());
    setMessage('');
    setCommitting(false);
    setCommitted(null);
    setCommitError(null);
  }, [reviewOpen]);

  // Auto-select the first file once the changed-file set loads (parity with the
  // prototype, which opens on the first diff rather than an empty prompt).
  useEffect(() => {
    if (reviewOpen && !selectedFile && files.length > 0) setSelectedFile(files[0]!.path);
  }, [reviewOpen, files, selectedFile]);

  const selected = useMemo(() => files.find((f) => f.path === selectedFile), [files, selectedFile]);
  const viewedCount = useMemo(() => files.filter((f) => viewed.has(f.path)).length, [files, viewed]);
  const unviewedCount = files.length - viewedCount;
  const fileCount = pending || loadError ? null : files.length;

  function handleClose() {
    setReviewOpen(false);
  }

  // Each scope reports a different file set, so a selection made in one has no
  // meaning in the next; clearing it re-arms the auto-select above.
  function handleScopeChange(next: ChangeScope) {
    setScope(next);
    setSelectedFile(null);
  }

  const toggleViewed = useCallback((path: string) => {
    setViewed((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  function openInWorkspace() {
    if (!selectedFile) return;
    emitSurfaceIntent({ type: 'open-file', path: selectedFile });
    handleClose();
  }

  async function handleCommit() {
    if (!projectId || !message.trim() || !fileCount) return;
    const changes = { fileCount, totalLines: (totalAdditions ?? 0) + (totalDeletions ?? 0) };
    setCommitting(true);
    setCommitError(null);
    try {
      await gitCommit(port, projectId, message.trim(), draftFolder ? { folder: draftFolder } : chatId);
      setCommitted(changes);
      announceTreeChange();
    } catch (err: unknown) {
      console.warn('[ReviewPanel] commit failed', err);
      setCommitError(err instanceof Error ? err.message : 'Commit failed');
    } finally {
      setCommitting(false);
    }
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
              onRetry={refetch}
            />
          </div>

          <div className="min-w-0 flex-1">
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
              onToggleViewed={() => selectedFile && toggleViewed(selectedFile)}
              onOpenInWorkspace={openInWorkspace}
              notesSession={notesSession}
            />
          </div>

          {scope === 'uncommitted' && (
            <ReviewCommitRail
              fileCount={fileCount}
              unviewedCount={unviewedCount}
              message={message}
              onMessageChange={setMessage}
              onCommit={handleCommit}
              onCancel={handleClose}
              committing={committing}
              committed={committed}
              error={commitError}
            />
          )}
        </div>

        <ReviewNotesBar session={notesSession} files={fileCount === null ? null : files} {...notes} />
      </DialogContent>
    </Dialog>
  );
}
