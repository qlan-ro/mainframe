import { Badge } from '@/components/ui/badge';

/**
 * Shown in the ViewerShell header while a file has unsaved edits. A saved file shows nothing.
 *
 * The hue rides the dot, not the label, and the chip is the neutral `secondary` Badge.
 */
export function SaveStatusChip({ dirty }: { dirty: boolean }) {
  if (!dirty) return null;
  return (
    <Badge data-testid="editor-save-status" variant="secondary">
      <span className="size-1.5 rounded-full bg-warning-dot" aria-hidden />
      unsaved
    </Badge>
  );
}
