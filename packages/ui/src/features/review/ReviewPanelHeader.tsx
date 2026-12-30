/**
 * ReviewPanelHeader — diff glyph + title + scope switcher + branch chip, then
 * file/line totals and a viewed counter. Mirrors the prototype ReviewModal
 * header (07-review.jsx 187-214). No inline/split diff-mode toggle (CmDiffEditor
 * is MergeView-only).
 *
 * One chip slot carries branch identity: the plain branch on the scopes that
 * describe one branch's working tree, and the comparison on `branch` — where a
 * badge repeating the branch beside "feat/x ↔ main" would say it twice.
 */
import { Check, GitBranch, GitCompare, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import type { ChangeScope } from './use-working-changes';
import { scopeHeaderView } from './review-scope-view';
import { ReviewScopeSwitcher } from './ReviewScopeSwitcher';

interface ReviewPanelHeaderProps {
  scope: ChangeScope;
  onScopeChange: (scope: ChangeScope) => void;
  branch: string | null;
  baseBranch: string | null;
  mergeBase: string | null;
  /** Null while the changed files are not known. */
  fileCount: number | null;
  /** Undefined on the scopes the daemon reports no stat for — see review-scope-view. */
  totalAdditions?: number;
  totalDeletions?: number;
  viewedCount: number;
  /** The files that need reading. */
  toView: number;
  onClose: () => void;
}

interface CountsProps {
  fileCount: number;
  viewedCount: number;
  toView: number;
  totals?: { additions: number; deletions: number };
}

function Counts({ fileCount, viewedCount, toView, totals }: CountsProps) {
  const allViewed = toView > 0 && viewedCount === toView;
  return (
    <>
      <span data-testid="review-file-counts" className="whitespace-nowrap text-xs text-muted-foreground">
        {fileCount} {fileCount === 1 ? 'file' : 'files'}
        {totals && (
          <>
            {' · '}
            <span className="font-semibold text-mf-diff-add-text">+{totals.additions}</span>{' '}
            <span className="font-semibold text-mf-diff-del-text">−{totals.deletions}</span>
          </>
        )}
      </span>

      <span
        data-testid="review-viewed-counter"
        className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-muted-foreground"
      >
        {allViewed && <Check className="size-3 text-success" strokeWidth={2.4} aria-hidden />}
        {viewedCount}/{toView} viewed
      </span>
    </>
  );
}

export function ReviewPanelHeader({
  scope,
  onScopeChange,
  branch,
  baseBranch,
  mergeBase,
  fileCount,
  totalAdditions,
  totalDeletions,
  viewedCount,
  toView,
  onClose,
}: ReviewPanelHeaderProps) {
  const { showTotals, compareLine } = scopeHeaderView(scope, { branch, baseBranch, mergeBase });

  return (
    // Close sits at the far RIGHT — every dialog closes on the right (stock
    // shadcn position); the old left-side X predates the port.
    <div className="flex h-[52px] shrink-0 items-center gap-3.5 border-b bg-background px-4">
      <div className="flex items-center gap-2.5">
        <GitCompare className="size-4 text-accent-ink" aria-hidden />
        <h2 className="text-base font-semibold text-foreground">Review changes</h2>
      </div>

      <ReviewScopeSwitcher scope={scope} onScopeChange={onScopeChange} />

      {compareLine ? (
        <Badge
          data-testid="review-scope-compare-line"
          variant="secondary"
          className="min-w-0 gap-1.5 text-xs font-normal text-muted-foreground"
        >
          <GitBranch aria-hidden />
          <FadeLabel>{compareLine}</FadeLabel>
        </Badge>
      ) : (
        branch && (
          // Branch names are UI sans, never mono (2026-08-05) — the identifier
          // signal is the glyph and the chip, not the typeface.
          <Badge
            data-testid="review-branch-badge"
            variant="secondary"
            className="min-w-0 gap-1.5 text-xs font-normal text-muted-foreground"
          >
            <GitBranch aria-hidden />
            <FadeLabel>{branch}</FadeLabel>
          </Badge>
        )
      )}

      <div className="flex-1" />

      {fileCount !== null && (
        <Counts
          fileCount={fileCount}
          viewedCount={viewedCount}
          toView={toView}
          totals={showTotals ? { additions: totalAdditions ?? 0, deletions: totalDeletions ?? 0 } : undefined}
        />
      )}

      <Button variant="ghost" size="icon" data-testid="review-close" onClick={onClose} aria-label="Close review">
        <X />
      </Button>
    </div>
  );
}
