import { Hint } from '@/components/ui/hint';
import type { RunTab } from '@/store/run-pane';
import { useTabUnsaved } from './use-tab-unsaved';

/** After a file name while the file has edits that are not saved. */
export function UnsavedDot({ tab }: { tab: RunTab }) {
  if (!useTabUnsaved(tab)) return null;
  return (
    <Hint label="Unsaved">
      <span
        data-testid={`workspace-tab-unsaved-${tab.id}`}
        role="img"
        aria-label="Unsaved"
        className="size-1.5 shrink-0 rounded-full bg-foreground"
      />
    </Hint>
  );
}
