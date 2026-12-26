import { cn } from '@/lib/utils';
import { GATE_BODY_INSET } from './shared/GateShell';
import { visibleLine } from './visible-text';

/** The folder a Codex edit asks to write in for the rest of the session. */
export function requestedFolder(toolName: string, input: Record<string, unknown>): string | undefined {
  return toolName === 'file_change' && typeof input.grantRoot === 'string' && input.grantRoot
    ? visibleLine(input.grantRoot)
    : undefined;
}

const [BEFORE, AFTER] = ['Accepting may also let the agent write anywhere in ', ' for this session.'];

/** The warning below, as plain text. */
export const folderWarning = (folder: string) => BEFORE + folder + AFTER;

/** "May": Codex takes one answer for the edit and the folder, and does not say whether it honours the folder. */
export function RequestedFolder({ folder }: { folder: string }) {
  return (
    <div
      data-testid="chat-permission-folder"
      className={cn('pr-4 pb-2 text-meta/[1.45] text-foreground', GATE_BODY_INSET)}
    >
      <p data-allowed-part="folder" tabIndex={-1} className="rounded-sm focus-visible:focus-line-inset">
        {BEFORE}
        <code
          dir="ltr"
          className="stored-order rounded-sm bg-code-surface box-decoration-clone px-[5px] font-mono wrap-anywhere whitespace-pre-wrap text-ink-secondary"
        >
          {folder}
        </code>
        {AFTER}
      </p>
    </div>
  );
}
