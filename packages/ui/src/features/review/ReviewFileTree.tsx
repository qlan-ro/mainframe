/**
 * ReviewFileTree — changed-file list with status badges + stat meters.
 *
 * Mirrors the prototype ReviewModal file list (07-review.jsx 218-241):
 * a "Changed files" heading, then rows with a tinted square status badge,
 * filename + dir, and a 5-square +/- stat meter. The active row gets the
 * selection tint; viewed (non-active) rows dim and strike through.
 *
 * Badge and meter are per-file facts the daemon only reports for some change
 * scopes, so each is omitted when absent rather than defaulted: a "modified"
 * badge on a file nobody classified, or a flat meter on a file nobody counted,
 * both state something the payload never said.
 */
import { SectionHeader } from '@/components/ui/section-header';
import { StateRow } from '@/features/shared/StateRow';
import { ChangeBadge } from '@/features/shared/ChangeBadge';
import { FadeLabel } from '@/components/ui/fade-label';
import type { WorkingChangeFile } from './use-working-changes';

interface ReviewFileTreeProps {
  files: WorkingChangeFile[];
  selectedFile: string | null;
  onSelectFile: (path: string) => void;
  viewedFiles?: Set<string>;
  loading?: boolean;
  /** Why the changes could not be read. */
  failure?: string;
  /** There is no branch to compare until the rebase in progress is finished. */
  comparisonWaits?: boolean;
  onRetry: () => void;
}

/** GitHub-style 5-square +/- proportion meter. */
function StatMeter({ path, additions, deletions }: { path: string; additions: number; deletions: number }) {
  const total = additions + deletions || 1;
  const addFrac = additions / total;
  const delFrac = (additions + deletions) / total;
  return (
    <span data-testid={`review-file-stat-${path}`} className="inline-flex shrink-0 items-center gap-[2px]">
      {Array.from({ length: 5 }, (_, i) => {
        const frac = (i + 1) / 5;
        const color =
          frac <= addFrac ? 'bg-success' : frac <= delFrac + 0.0001 && addFrac < frac ? 'bg-destructive' : 'bg-accent';
        return <span key={i} className={`size-[9px] rounded-[2px] ${color}`} />;
      })}
    </span>
  );
}

/** What the list says while it has no files to show. */
function NoFiles({
  loading,
  failure,
  comparisonWaits,
  onRetry,
}: Pick<ReviewFileTreeProps, 'loading' | 'failure' | 'comparisonWaits' | 'onRetry'>) {
  if (failure !== undefined) {
    return (
      <div data-testid="review-load-error">
        <StateRow
          state="failed"
          wrap
          message="Couldn’t load the changes"
          reason={failure}
          onRetry={onRetry}
          testId="review-load-retry"
        />
      </div>
    );
  }
  if (loading)
    return <StateRow state="loading" onRetry={onRetry} testId="review-load-retry" message="Loading changes…" />;
  return (
    <div data-testid="review-file-tree-empty" className="text-meta text-muted-foreground">
      {comparisonWaits ? (
        'A rebase is in progress. The branch’s changes show here once it is finished.'
      ) : (
        <StateRow state="empty" message="No changes to review" />
      )}
    </div>
  );
}

export function ReviewFileTree({
  files,
  selectedFile,
  onSelectFile,
  viewedFiles,
  loading,
  failure,
  comparisonWaits,
  onRetry,
}: ReviewFileTreeProps) {
  return (
    <div className="flex h-full flex-col">
      <SectionHeader className="shrink-0 px-3.5 pt-3">Changed files</SectionHeader>
      {files.length === 0 ? (
        <div className="px-3.5 py-1">
          <NoFiles loading={loading} failure={failure} comparisonWaits={comparisonWaits} onRetry={onRetry} />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
          {files.map((f) => {
            const isSelected = selectedFile === f.path;
            const isViewed = viewedFiles?.has(f.path) ?? false;
            const fileName = f.path.split('/').pop() ?? f.path;
            const dirPath = f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : '';
            return (
              <button
                key={f.path}
                type="button"
                data-testid={`review-file-row-${f.path}`}
                aria-current={isSelected || undefined}
                onClick={() => onSelectFile(f.path)}
                className={`mb-px flex w-full items-center gap-2.5 rounded-md border-none px-2.5 py-1.5 text-left ${
                  isSelected ? 'bg-chrome-selected' : 'bg-transparent hover:bg-accent'
                } ${isViewed && !isSelected ? 'opacity-55' : ''}`}
              >
                {f.status && <ChangeBadge data-testid={`review-file-status-${f.path}`} status={f.status} />}
                <span className="flex min-w-0 flex-1 flex-col">
                  <FadeLabel
                    tooltip={f.path}
                    className={`font-mono text-xs text-foreground ${isSelected ? 'font-semibold' : 'font-medium'} ${isViewed ? 'line-through' : ''}`}
                  >
                    {fileName}
                  </FadeLabel>
                  {dirPath && <FadeLabel className="text-xs text-muted-foreground">{dirPath}</FadeLabel>}
                </span>
                {f.additions !== undefined && f.deletions !== undefined && (
                  <StatMeter path={f.path} additions={f.additions} deletions={f.deletions} />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
