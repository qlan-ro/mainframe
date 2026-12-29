/**
 * The right column of Review, which finishes the work under review. While a rebase
 * is stopped it has no message, because Git keeps the original ones, and continues
 * the rebase instead of committing.
 */
import { FieldMessage } from '@/components/ui/field-feedback';
import type { ReactNode } from 'react';
import type { GitOperation } from '@qlan-ro/mainframe-types';
import { Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

const countFiles = (count: number) => `${count} ${count === 1 ? 'file' : 'files'}`;

interface ReviewCommitRailProps {
  /** Null while the changed files are not known. */
  fileCount: number | null;
  unviewedCount: number;
  /** The listed files can be committed as they were read. */
  ready: boolean;
  /** Known once the changed files are. */
  activeOperation: GitOperation | undefined;
  message: string;
  onMessageChange: (value: string) => void;
  /** Continues the rebase while one is stopped, else commits. */
  onSubmit: () => void;
  onCancel: () => void;
  busy: boolean;
  /** The files of the next conflict the rebase stopped at. */
  conflicts: readonly string[] | null;
  error: string | null;
}

function Hint({ children }: { children: ReactNode }) {
  return (
    <p data-testid="review-commit-hint" className="mb-3 text-xs leading-relaxed text-muted-foreground">
      {children}
    </p>
  );
}

function StoppedAgain({ conflicts }: { conflicts: readonly string[] }) {
  return (
    <div role="status" data-testid="review-rebase-stopped" className="mb-3 text-xs leading-relaxed text-foreground">
      The rebase stopped at another conflict. Resolve it, mark the files with{' '}
      <code className="font-mono whitespace-nowrap">git add</code>, then continue.
      <ul className="mt-1.5 flex flex-col gap-1 font-mono wrap-anywhere">
        {conflicts.map((path) => (
          <li key={path}>{path}</li>
        ))}
      </ul>
    </div>
  );
}

function submitLabel(rebasing: boolean, emptyMerge: boolean, fileCount: number | null): string {
  if (rebasing) return 'Continue rebase';
  if (emptyMerge) return 'Finish merge';
  return fileCount === null ? 'Commit' : `Commit ${countFiles(fileCount)}`;
}

export function ReviewCommitRail(props: ReviewCommitRailProps) {
  const { fileCount, unviewedCount, activeOperation, message, busy, conflicts, error } = props;
  const rebasing = activeOperation === 'rebase';
  const emptyMerge = activeOperation === 'merge' && fileCount === 0;
  const canCommit = message.trim().length > 0 && (Boolean(fileCount) || emptyMerge);
  const missing = message.trim() ? 'Tick a file first' : 'Write a commit message first';

  return (
    <div className="flex w-[280px] shrink-0 flex-col border-l bg-card p-4 @max-[1000px]/review:w-[210px]">
      <div className="mb-3 text-sm font-semibold text-foreground">{rebasing ? 'Rebase' : 'Commit'}</div>

      {!rebasing && (
        <Textarea
          data-testid="review-commit-input"
          aria-label="What changed"
          value={message}
          onChange={(e) => props.onMessageChange(e.target.value)}
          placeholder="Summary of changes…"
          spellCheck={false}
          className="mb-3 h-[76px] resize-none text-small leading-snug"
        />
      )}

      <div className="mb-3 min-h-0 flex-1 overflow-y-auto">
        {rebasing && conflicts && <StoppedAgain conflicts={conflicts} />}
        {rebasing && (
          <Hint>
            The files listed go into the commit the rebase stopped at, which keeps its message. The rest of the branch
            follows.
          </Hint>
        )}
        {emptyMerge && (
          <Hint>Every conflict was resolved to this branch’s version, so the merge changes no files.</Hint>
        )}
        {unviewedCount > 0 && (
          <p data-testid="review-commit-unviewed-warning" className="mb-3 text-xs text-muted-foreground">
            {`${countFiles(unviewedCount)} not viewed`}
          </p>
        )}
        {error && (
          <div data-testid="review-commit-error" className="mb-3 wrap-anywhere">
            <FieldMessage error={error} />
          </div>
        )}
      </div>

      <Button
        className="mb-2"
        data-testid="review-commit-submit"
        busy={busy}
        disabledReason={
          !props.ready ? 'The changes can’t be read right now' : rebasing || canCommit ? undefined : missing
        }
        onClick={props.onSubmit}
      >
        <Check strokeWidth={2.4} aria-hidden />
        {submitLabel(rebasing, emptyMerge, fileCount)}
      </Button>
      <Button variant="outline" data-testid="review-commit-cancel" onClick={props.onCancel}>
        {rebasing ? 'Close' : 'Cancel'}
      </Button>
    </div>
  );
}
