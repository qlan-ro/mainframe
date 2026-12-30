/**
 * The right column of Review, which finishes the work under review. While a rebase
 * is stopped it has no message, because Git keeps the original ones, and continues
 * the rebase instead of committing.
 */
import { FieldMessage } from '@/components/ui/field-feedback';
import type { ReactNode } from 'react';
import type { GitOperation } from '@qlan-ro/mainframe-types';
import { Check, RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint as Tip } from '@/components/ui/hint';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { ReviewCommitEnd } from './ReviewCommitEnd';
import type { CommitEnd } from './review-push';
import type { CommitBusy } from './use-review-commit';
import type { CommitMessage } from './use-commit-message';

const countFiles = (count: number) => `${count} ${count === 1 ? 'file' : 'files'}`;

interface ReviewCommitRailProps {
  /** Null while the changed files are not known. */
  fileCount: number | null;
  unviewedCount: number;
  /** The listed files can be committed as they were read. */
  ready: boolean;
  /** Known once the changed files are. */
  activeOperation: GitOperation | undefined;
  written: CommitMessage;
  /** Continues the rebase while one is stopped, else commits. */
  onSubmit: () => void;
  onCommitAndPush: () => void;
  /** After a push that failed. */
  onPush: () => void;
  onClose: () => void;
  end: CommitEnd | null;
  busy: CommitBusy;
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

/** Where the message comes from, and another try at it. */
function WrittenBy({ source, rewrite }: Pick<CommitMessage, 'source' | 'rewrite'>) {
  if (!source) return null;
  const writing = source === 'writing';
  return (
    <div data-testid="review-commit-source" className="mb-3 flex h-6 items-center gap-2 text-xs text-muted-foreground">
      {writing && <Spinner className="size-3.5" aria-hidden />}
      <span role="status" className="min-w-0 flex-1">
        {writing ? 'Writing from this session…' : 'Written from this session'}
      </span>
      {!writing && (
        <Tip label="Write it again">
          <Button
            variant="ghost"
            size="icon-xs"
            data-testid="review-commit-rewrite"
            aria-label="Write the message again"
            onClick={rewrite}
          >
            <RotateCw aria-hidden />
          </Button>
        </Tip>
      )}
    </div>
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

function Notes(props: ReviewCommitRailProps & { rebasing: boolean; emptyMerge: boolean }) {
  const { rebasing, emptyMerge, conflicts, unviewedCount, error } = props;
  return (
    <div className="mb-3 min-h-0 flex-1 overflow-y-auto">
      {rebasing && conflicts && <StoppedAgain conflicts={conflicts} />}
      {rebasing && (
        <Hint>
          The files listed go into the commit the rebase stopped at, which keeps its message. The rest of the branch
          follows.
        </Hint>
      )}
      {emptyMerge && <Hint>Every conflict was resolved to this branch’s version, so the merge changes no files.</Hint>}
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
  );
}

const RUNNING = 'The changes are being committed';

function Actions(props: ReviewCommitRailProps & { rebasing: boolean; emptyMerge: boolean }) {
  const { rebasing, emptyMerge, fileCount, busy, ready, written } = props;
  const canCommit = written.message.trim().length > 0 && (Boolean(fileCount) || emptyMerge);
  const missing = written.message.trim() ? 'Tick a file first' : 'Write a commit message first';
  const unready = rebasing || canCommit ? undefined : missing;
  const disabledReason = ready ? unready : 'The changes can’t be read right now';
  return (
    <>
      <Button
        className="mb-2"
        data-testid="review-commit-submit"
        busy={busy === 'submit'}
        disabledReason={busy ? RUNNING : disabledReason}
        onClick={props.onSubmit}
      >
        <Check strokeWidth={2.4} aria-hidden />
        {submitLabel(rebasing, emptyMerge, fileCount)}
      </Button>
      {rebasing ? (
        <Button variant="outline" data-testid="review-rebase-close" onClick={props.onClose}>
          Close
        </Button>
      ) : (
        <Button
          variant="outline"
          data-testid="review-commit-push"
          busy={busy === 'push'}
          disabledReason={busy ? RUNNING : disabledReason}
          onClick={props.onCommitAndPush}
        >
          Commit and push
        </Button>
      )}
    </>
  );
}

export function ReviewCommitRail(props: ReviewCommitRailProps) {
  const { fileCount, activeOperation, written, end } = props;
  const rebasing = activeOperation === 'rebase';
  const kind = { rebasing, emptyMerge: activeOperation === 'merge' && fileCount === 0 };

  return (
    <div className="flex w-[280px] shrink-0 flex-col border-l bg-card p-4 @max-[1000px]/review:w-[210px]">
      <div className="mb-3 text-sm font-semibold text-foreground">{rebasing ? 'Rebase' : 'Commit'}</div>
      {/* Mounted before the push ends: a screen reader reads out only what changes inside it. */}
      <div role="status" className={end ? 'flex min-h-0 flex-1 flex-col' : undefined}>
        {end && <ReviewCommitEnd end={end} busy={props.busy !== null} onDone={props.onClose} onPush={props.onPush} />}
      </div>
      {!end && (
        <>
          {!rebasing && (
            <Textarea
              data-testid="review-commit-input"
              aria-label="What changed"
              value={written.message}
              onChange={(e) => written.setMessage(e.target.value)}
              placeholder="Summary of changes…"
              spellCheck={false}
              className="mb-2 h-40 resize-none text-small leading-snug"
            />
          )}
          {!rebasing && <WrittenBy source={written.source} rewrite={written.rewrite} />}
          <Notes {...props} {...kind} />
          <Actions {...props} {...kind} />
        </>
      )}
    </div>
  );
}
