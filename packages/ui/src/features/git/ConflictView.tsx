/**
 * ConflictView — lists conflict files + Abort action, which asks first; shown
 * for an active merge/rebase operation. No in-app conflict editor (parity with desktop).
 */
import { AlertTriangle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { requestGitConfirm } from './git-confirm';

export interface ConflictFile {
  status: string;
  path: string;
}

export interface ConflictViewProps {
  conflictFiles: ConflictFile[];
  activeOperation?: 'merge' | 'rebase';
  onAbort: () => void;
  aborting: boolean;
}

async function confirmAbort(label: string, operation: string): Promise<boolean> {
  return requestGitConfirm({
    title: `${label}?`,
    body: `The branch goes back to how it was before the ${operation}. Conflicts you have already resolved are lost.`,
    confirmLabel: label,
    cancelLabel: 'Keep going',
    destructive: true,
  });
}

export function ConflictView({ conflictFiles, activeOperation, onAbort, aborting }: ConflictViewProps) {
  const hasConflicts = conflictFiles.length > 0;
  const operationInProgress = !hasConflicts && activeOperation;

  const operation = activeOperation ?? 'operation';
  const abortLabel = activeOperation ? `Abort ${activeOperation}` : 'Abort';

  const headerLabel = operationInProgress
    ? `${activeOperation === 'rebase' ? 'Rebase' : 'Merge'} in progress`
    : 'Merge / rebase conflicts';

  return (
    <div data-testid="git-conflict-view" className="min-w-[280px]">
      {/* No rounded-t here — the parent card (PANEL_CARD_SHELL) is overflow-hidden with
          the matching rounded corner, so this header bleeds edge-to-edge under it
          per the design's edge-to-edge danger header (finding 10.1). */}
      <div className="flex items-center gap-2 border-b border-fail/15 bg-fail/6 px-3 py-2">
        <AlertTriangle size={14} className="shrink-0 text-fail" />
        <span className="text-sm font-semibold text-fail">{headerLabel}</span>
        {hasConflicts && (
          <span className="shrink-0 rounded-full border border-fail/30 px-1.5 py-0.5 font-mono text-xs font-bold text-fail">
            {conflictFiles.length}
          </span>
        )}
      </div>

      {operationInProgress ? (
        <div className="px-3 py-3 text-sm leading-relaxed text-muted-foreground">
          A {activeOperation} is in progress. Ask an agent to continue the {activeOperation}, use an external editor, or
          abort to return to the previous state.
        </div>
      ) : (
        <>
          <div className="max-h-40 overflow-y-auto py-1">
            {conflictFiles.map((f) => (
              <div key={f.path} className="flex items-center gap-2 px-3 py-1 text-sm">
                <span className="inline-flex size-4.5 shrink-0 items-center justify-center rounded-sm bg-fail/6 font-mono text-xs font-bold text-fail">
                  C
                </span>
                <span className="truncate text-foreground" style={{ direction: 'rtl', textAlign: 'left' }}>
                  {f.path}
                </span>
              </div>
            ))}
          </div>

          <div className="border-t border-border px-3 py-2">
            <p className="text-xs leading-relaxed text-muted-foreground">
              Ask an agent to resolve the conflicts, or use an external editor. Once resolved, stage and commit to
              complete the operation.
            </p>
          </div>
        </>
      )}

      <div className="flex justify-end border-t border-border px-3 py-2">
        <Button
          data-testid="git-conflict-abort"
          variant="outline"
          size="sm"
          onClick={() => void confirmAbort(abortLabel, operation).then((ok) => ok && onAbort())}
          disabled={aborting}
        >
          {aborting && <Loader2 className="size-3 animate-spin" />}
          {aborting ? 'Aborting…' : abortLabel}
        </Button>
      </div>
    </div>
  );
}
