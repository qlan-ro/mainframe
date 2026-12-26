import { CenteredState } from '@/features/shared/CenteredState';
import { errorMessage } from '@/lib/error-message';
import { useEffect, useState } from 'react';
import { CmDiffEditorWithComments } from '@/features/editor/inline-comments/CmDiffEditorWithComments';
import { getWorkingDiff } from '@/lib/api/git';
import { getSessionDiff } from '@/lib/api/files';
import { inferLanguage } from '@/lib/editor/file-types';
import { useFileNotes } from '@/features/editor/inline-comments/use-file-notes';
import type { WorkingChangeFile } from './use-working-changes';

/**
 * Where a file's two sides come from. `git`: the file at `base` (HEAD when
 * absent; read from `oldPath` for a rename) against the working tree.
 * `session`: the file before and after the session's edits.
 */
export type DiffSource = { kind: 'git'; base?: string; oldPath?: string } | { kind: 'session' };

interface LoadedDiff {
  original: string;
  modified: string;
  /** The session's edits could not be replayed; git's view stands in. */
  fellBackToGit: boolean;
}

interface ReviewDiffViewProps {
  port: number;
  projectId: string;
  chatId?: string;
  draftFolder: string | undefined;
  file: string;
  source: DiffSource;
  /** The changed files, a new list on every reload: the diff is read again then. */
  files: readonly WorkingChangeFile[];
}

interface NotedDiffProps {
  file: string;
  diff: LoadedDiff;
  fromGit: boolean;
}

function NotedDiff({ file, diff, fromGit }: NotedDiffProps) {
  const model = useFileNotes({ filePath: file, source: diff.modified, sayChanged: fromGit });
  return (
    <CmDiffEditorWithComments
      original={diff.original}
      modified={diff.modified}
      language={inferLanguage(file)}
      path={file}
      filePath={file}
      readOnly
      model={model}
      reviewRanges={model.notes}
    />
  );
}

export function ReviewDiffView({ port, projectId, chatId, draftFolder, file, source, files }: ReviewDiffViewProps) {
  const [diff, setDiff] = useState<LoadedDiff | null>(null);
  // Primitive effect deps: a fresh `source` object each render must not refetch.
  const sourceKind = source.kind;
  const base = source.kind === 'git' ? source.base : undefined;
  const oldPath = source.kind === 'git' ? source.oldPath : undefined;
  const [error, setError] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const retry = () => setAgain((count) => count + 1);

  useEffect(() => {
    let cancelled = false;
    const request: Promise<LoadedDiff> =
      sourceKind === 'session'
        ? getSessionDiff(port, chatId ?? '', file).then((d) => ({ ...d, fellBackToGit: d.source === 'git' }))
        : getWorkingDiff(port, projectId, file, { chatId, folder: draftFolder, base, oldPath }).then((d) => ({
            ...d,
            fellBackToGit: false,
          }));
    request
      .then((d) => {
        if (cancelled) return;
        setDiff(d);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          console.warn('[ReviewDiffView] Failed to load diff', file, err);
          setDiff(null);
          setError(errorMessage(err));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [port, projectId, file, chatId, draftFolder, sourceKind, base, oldPath, files, again]);

  return (
    <div className="flex flex-col h-full">
      {error && (
        <CenteredState
          state="failed"
          message="Couldn’t load the changes"
          reason={error}
          onRetry={retry}
          testId="review-diff-retry"
        />
      )}

      {diff?.fellBackToGit && (
        <div data-testid="review-session-diff-fallback" className="px-4 py-2 text-xs text-muted-foreground">
          Later changes to this file stop the session&apos;s edits from replaying, so this compares it with the last
          commit before the session started.
        </div>
      )}

      {diff && (
        <div className="min-h-0 flex-1 @max-[1000px]/review:[&_.cm-mergeViewEditors:has([data-note-editor])>.cm-mergeViewEditor:first-child]:flex-[0_0_0px]!">
          <NotedDiff file={file} diff={diff} fromGit={sourceKind === 'git' || diff.fellBackToGit} />
        </div>
      )}

      {!error && !diff && (
        <CenteredState state="loading" message="Loading the changes…" onRetry={retry} testId="review-diff-retry" />
      )}
    </div>
  );
}
