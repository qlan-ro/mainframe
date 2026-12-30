/** The panel body for an interrupted run whose steps are gone after a restart. */
import { FileWarning } from 'lucide-react';

export function WorkflowRunUnavailable() {
  return (
    <p className="flex items-start gap-2 px-1.5 py-2 text-xs text-foreground">
      <FileWarning size={13} className="mt-px shrink-0 text-muted-foreground" aria-hidden />
      This run was interrupted, and its steps were not saved.
    </p>
  );
}
