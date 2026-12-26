/**
 * ReviewDiffPane — center column: the per-file toolbar above the diff.
 * Composes ReviewFileToolbar + ReviewDiffView for the selected file, or an
 * empty prompt when nothing is selected. Split out of ReviewPanel to keep the
 * orchestrator small.
 */
import { ReviewFileToolbar } from './ReviewFileToolbar';
import { ReviewDiffView, type DiffSource } from './ReviewDiffView';
import type { WorkingChangeFile } from './use-working-changes';

interface ReviewDiffPaneProps {
  port: number;
  projectId: string;
  chatId?: string;
  draftFolder: string | undefined;
  file: string | null;
  source: DiffSource;
  /** The changed files, a new list on every reload: the diff is read again then. */
  files: readonly WorkingChangeFile[];
  /** Absent for scopes with no per-file stat. */
  additions?: number;
  deletions?: number;
  viewed: boolean;
  onToggleViewed: () => void;
  onOpenInWorkspace: () => void;
  notesSession: string;
}

export function ReviewDiffPane({
  port,
  projectId,
  chatId,
  draftFolder,
  file,
  source,
  files,
  additions,
  deletions,
  viewed,
  onToggleViewed,
  onOpenInWorkspace,
  notesSession,
}: ReviewDiffPaneProps) {
  if (!file) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
        Select a file to review
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <ReviewFileToolbar
        file={file}
        additions={additions}
        deletions={deletions}
        viewed={viewed}
        onToggleViewed={onToggleViewed}
        onOpenInWorkspace={onOpenInWorkspace}
      />
      <div className="min-h-0 flex-1">
        <ReviewDiffView
          key={JSON.stringify([projectId, chatId, draftFolder, file, source])}
          port={port}
          projectId={projectId}
          chatId={chatId}
          draftFolder={draftFolder}
          file={file}
          source={source}
          files={files}
          notesSession={notesSession}
        />
      </div>
    </div>
  );
}
