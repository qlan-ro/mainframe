import type { RunTab } from '@/store/run-pane';
import { useTabUnsaved } from './use-tab-unsaved';

/** On the icon of a file with edits that are not saved. */
export function UnsavedDot({ tab }: { tab: RunTab }) {
  if (!useTabUnsaved(tab)) return null;
  return (
    <span
      data-testid={`workspace-tab-unsaved-${tab.id}`}
      role="img"
      aria-label="Unsaved"
      className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-foreground"
    />
  );
}
