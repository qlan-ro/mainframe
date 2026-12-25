/**
 * ConflictView — lists the conflicted files, hands them to the agent, or aborts,
 * which asks first. Shown for an active merge/rebase operation. No in-app
 * conflict editor.
 */
import { AlertTriangle, Loader2 } from 'lucide-react';
import { FileName } from './MergePreview';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { Button } from '@/components/ui/button';
import { requestGitConfirm } from './git-confirm';

export interface ConflictFile {
  status: string;
  path: string;
}

export interface ConflictViewProps {
  conflictFiles: ConflictFile[];
  current?: string;
  other?: string;
  onOpenFile?: () => void;
  activeOperation?: 'merge' | 'rebase';
  /** Absent when no open session works in this folder: the dialog then says what to do instead. */
  onAskAgent?: () => void;
  onAbort: () => void;
  aborting: boolean;
}

export function conflictTitle(hasConflicts: boolean, activeOperation?: 'merge' | 'rebase'): string {
  if (!activeOperation) return 'Merge / rebase conflicts';
  return `${activeOperation === 'rebase' ? 'Rebase' : 'Merge'} ${hasConflicts ? 'conflicts' : 'in progress'}`;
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

export function ConflictView({
  current,
  other,
  onOpenFile,
  conflictFiles,
  activeOperation,
  onAskAgent,
  onAbort,
  aborting,
}: ConflictViewProps) {
  const hasConflicts = conflictFiles.length > 0;
  const operationInProgress = !hasConflicts && activeOperation;

  const rebasing = activeOperation === 'rebase';
  const operation = activeOperation ?? 'operation';
  const abortLabel = activeOperation ? `Abort ${activeOperation}` : 'Abort';

  return (
    <div data-testid="git-conflict-view" className="min-w-[280px]">
      {/* No rounded-t here — the parent card (PANEL_CARD_SHELL) is overflow-hidden with
          the matching rounded corner, so this header bleeds edge-to-edge under it
          per the design's edge-to-edge danger header (finding 10.1). */}
      <div className="flex items-center gap-2 border-b border-fail/15 bg-fail/6 px-3 py-2">
        <AlertTriangle size={14} className="shrink-0 text-fail" />
        <span className="text-sm font-semibold text-fail">{conflictTitle(hasConflicts, activeOperation)}</span>
        {hasConflicts && (
          <span className="shrink-0 rounded-full border border-fail/30 px-1.5 py-0.5 font-mono text-xs font-bold text-fail">
            {conflictFiles.length}
          </span>
        )}
      </div>

      {current && (
        <p className="break-all px-3 pt-2 text-xs text-muted-foreground">
          {current}
          {other && ` · ${other}`}
        </p>
      )}
      {operationInProgress ? (
        <div className="px-3 py-3 text-sm leading-relaxed text-muted-foreground">
          A {activeOperation} is in progress. {rebasing ? 'Continue' : 'Finish'} it in Review, ask an agent to do it, or
          abort to return to the previous state.
        </div>
      ) : (
        <>
          <div className="max-h-40 overflow-y-auto py-1">
            {conflictFiles.map((f) => (
              <Button
                key={f.path}
                data-testid={`git-conflict-file-${f.path}`}
                variant="ghost"
                className="flex w-full justify-start"
                onClick={() => {
                  onOpenFile?.();
                  emitSurfaceIntent({ type: 'open-file', path: f.path });
                }}
              >
                <FileName path={f.path} />
              </Button>
            ))}
          </div>

          <div className="border-t border-border px-3 py-2">
            <p className="text-xs leading-relaxed text-muted-foreground">
              {onAskAgent ? (
                'The agent gets a message with these files. You can read and change it before you send it.'
              ) : (
                <>
                  No session is open in this folder. Open one and ask its agent to resolve these files, or resolve them
                  in your editor, mark them with <code className="font-mono whitespace-nowrap">git add</code> and{' '}
                  {rebasing ? 'continue the rebase' : 'commit'}.
                </>
              )}
            </p>
          </div>
        </>
      )}

      <div className="flex flex-wrap justify-end gap-2 border-t border-border px-3 py-2">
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
        {hasConflicts && onAskAgent && (
          <Button data-testid="git-conflict-ask-agent" size="sm" onClick={onAskAgent} disabled={aborting}>
            Ask agent to resolve
          </Button>
        )}
      </div>
    </div>
  );
}
