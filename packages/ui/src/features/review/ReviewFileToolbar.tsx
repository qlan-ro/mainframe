/**
 * ReviewFileToolbar — 40px toolbar above the diff for the selected file.
 * Mirrors the prototype ReviewModal file toolbar (07-review.jsx 245-270):
 * filename · dir/ · +X −Y · spacer · "Open in workspace" · "Mark viewed" toggle.
 */
import { Check, ExternalLink } from 'lucide-react';
import { FadeLabel } from '@/components/ui/fade-label';
import { Button } from '@/components/ui/button';
import { Toggle } from '@/components/ui/toggle';

interface ReviewFileToolbarProps {
  file: string;
  /** Absent for scopes with no per-file stat; the counts are then omitted. */
  additions?: number;
  deletions?: number;
  viewed: boolean;
  /** Absent for a file nobody has to read. */
  onToggleViewed?: () => void;
  onOpenInWorkspace: () => void;
}

export function ReviewFileToolbar({
  file,
  additions,
  deletions,
  viewed,
  onToggleViewed,
  onOpenInWorkspace,
}: ReviewFileToolbarProps) {
  const dir = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '';
  const name = file.split('/').pop() ?? file;

  return (
    <div className="flex h-10 shrink-0 items-center gap-2.5 border-b bg-card px-3.5">
      <FadeLabel className="font-mono text-xs font-semibold text-foreground">{name}</FadeLabel>
      {dir && <FadeLabel className="font-mono text-xs text-muted-foreground">{dir}/</FadeLabel>}
      {additions !== undefined && deletions !== undefined && (
        <span data-testid="review-file-toolbar-stat" className="inline-flex gap-2 font-mono text-xs">
          <span className="font-semibold text-mf-diff-add-text">+{additions}</span>
          <span className="font-semibold text-mf-diff-del-text">−{deletions}</span>
        </span>
      )}

      <div className="flex-1" />

      <Button
        variant="outline"
        aria-label="Open in workspace"
        data-testid="review-open-in-workspace"
        onClick={onOpenInWorkspace}
      >
        <ExternalLink aria-hidden />
        <span className="@max-[1000px]/review:hidden">Open in workspace</span>
      </Button>

      {onToggleViewed && (
        <Toggle
          variant="outline"
          size="sm"
          data-testid="review-viewed-toggle"
          pressed={viewed}
          onPressedChange={onToggleViewed}
          className="shrink-0 data-[state=on]:border-success/40 data-[state=on]:bg-success/10 data-[state=on]:text-foreground"
        >
          {viewed && <Check strokeWidth={2.6} className="text-success" aria-hidden />}
          {viewed ? 'Viewed' : 'Mark viewed'}
        </Toggle>
      )}
    </div>
  );
}
