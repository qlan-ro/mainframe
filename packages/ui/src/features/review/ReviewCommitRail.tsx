/**
 * ReviewCommitRail — 280px right column: commit-message composer + commit action.
 * Mirrors the prototype ReviewModal commit rail (07-review.jsx 279-327):
 * title · textarea · prefix chips · files not viewed · Commit · Cancel,
 * plus a committed success state.
 *
 * Presentational: message + committed state live in ReviewPanel; this calls
 * onMessageChange / onCommit / onCancel.
 */
import { Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';

const TYPES = ['feat', 'fix', 'refactor', 'chore', 'docs'];
const TYPE = new RegExp(`^(?:${TYPES.join('|')})(?=(?:\\([^)]*\\))?!?:)`);

/** Swaps the message's commit type, keeping its scope and text, or puts one in front. */
function withType(message: string, type: string): string {
  return TYPE.test(message) ? message.replace(TYPE, type) : `${type}: ${message.trimStart()}`;
}

const countFiles = (count: number) => `${count} ${count === 1 ? 'file' : 'files'}`;

export interface CommittedChanges {
  fileCount: number;
  totalLines: number;
}

interface ReviewCommitRailProps {
  /** Null while the changed files are not known. */
  fileCount: number | null;
  unviewedCount: number;
  message: string;
  onMessageChange: (value: string) => void;
  onCommit: () => void;
  onCancel: () => void;
  committing: boolean;
  /** What went into the commit just made; the changes themselves are gone by then. */
  committed: CommittedChanges | null;
  error: string | null;
}

export function ReviewCommitRail({
  fileCount,
  unviewedCount,
  message,
  onMessageChange,
  onCommit,
  onCancel,
  committing,
  committed,
  error,
}: ReviewCommitRailProps) {
  const canCommit = message.trim().length > 0 && !committing && Boolean(fileCount);
  const files = fileCount === null ? '' : ` ${countFiles(fileCount)}`;

  return (
    <div className="flex w-[280px] shrink-0 flex-col border-l bg-card p-4 @max-[1000px]/review:w-[210px]">
      <div className="mb-3 text-sm font-semibold text-foreground">Commit</div>

      {committed ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2.5 text-center">
          <span className="inline-flex size-11 items-center justify-center rounded-full bg-success/10">
            <Check size={22} strokeWidth={2.4} className="text-success" aria-hidden />
          </span>
          <div className="text-sm font-semibold text-foreground">Changes committed</div>
          <div className="font-mono text-xs text-muted-foreground">
            {countFiles(committed.fileCount)} · {committed.totalLines} lines
          </div>
          <Button size="sm" className="mt-1.5" data-testid="review-commit-done" onClick={onCancel}>
            Done
          </Button>
        </div>
      ) : (
        <>
          <Textarea
            data-testid="review-commit-input"
            value={message}
            onChange={(e) => onMessageChange(e.target.value)}
            placeholder="Summary of changes…"
            spellCheck={false}
            className="mb-2 h-[76px] resize-none text-xs leading-snug"
          />

          <div className="mb-3.5 flex flex-wrap gap-1.5">
            {TYPES.map((type) => (
              <Button
                key={type}
                variant="outline"
                size="sm"
                data-testid={`review-commit-suggestion-${type}`}
                onClick={() => onMessageChange(withType(message, type))}
                className="h-6 rounded-full px-2.5 text-xs font-normal text-muted-foreground hover:border-primary"
              >
                {type}:
              </Button>
            ))}
          </div>

          {unviewedCount > 0 && (
            <p data-testid="review-commit-unviewed-warning" className="mb-3 text-xs text-muted-foreground">
              {`${countFiles(unviewedCount)} not viewed`}
            </p>
          )}

          {error && (
            <div data-testid="review-commit-error" className="mb-3 text-xs text-fail">
              {error}
            </div>
          )}

          <div className="flex-1" />

          <Button className="mb-2" data-testid="review-commit-submit" disabled={!canCommit} onClick={onCommit}>
            <Check strokeWidth={2.4} aria-hidden />
            {committing ? 'Committing…' : `Commit${files}`}
          </Button>
          <Button size="sm" variant="outline" data-testid="review-commit-cancel" onClick={onCancel}>
            Cancel
          </Button>
        </>
      )}
    </div>
  );
}
