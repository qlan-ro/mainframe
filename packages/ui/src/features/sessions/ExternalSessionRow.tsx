/**
 * One importable CLI transcript, inside the import dialog.
 *
 * Two lines rather than the sidebar's one: nothing here is a session the user
 * already knows, so the branch and worktree that identify it have to be on
 * screen, not behind a hover.
 *
 * Every row's Import disables while any import is in flight — the daemon writes
 * one chat per call and a second click mid-write would race the reload.
 */
import type { ExternalSession } from '@qlan-ro/mainframe-types';
import { Button, RowActions } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { FieldMessage } from '@/components/ui/field-feedback';
import { formatRelativeTime } from '@/features/sessions/view-model/relative-time';

/** Transcript prompts carry CLI system tags the user never wrote. */
function cleanPrompt(text: string): string {
  return text
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The part of `cwd` below the project root — a worktree name, or nothing. */
function worktreeLabel(cwd: string | undefined, projectPath: string | undefined): string | null {
  if (cwd === undefined || projectPath === undefined || cwd === projectPath) return null;
  const prefix = projectPath.endsWith('/') ? projectPath : `${projectPath}/`;
  return cwd.startsWith(prefix) ? cwd.slice(prefix.length) : cwd;
}

function relativeIso(iso: string): string {
  const ts = new Date(iso).getTime();
  return Number.isNaN(ts) ? 'Unknown' : formatRelativeTime(ts, Date.now());
}

interface ExternalSessionRowProps {
  session: ExternalSession;
  projectPath: string | undefined;
  /** The session id currently importing, if any — locks every row's action. */
  importing: string | null;
  /** Why importing this one failed. */
  error?: string;
  onImport: (session: ExternalSession) => void;
}

export function ExternalSessionRow({ session, projectPath, importing, error, onImport }: ExternalSessionRowProps) {
  const worktree = worktreeLabel(session.cwd, projectPath);
  const title = session.title ?? (session.firstPrompt ? cleanPrompt(session.firstPrompt) : 'Untitled session');
  const isThis = importing === session.sessionId;

  return (
    <div
      data-testid="external-session-item"
      className="group flex items-start gap-2 rounded-md px-2 py-2 hover:bg-muted"
    >
      <div className="min-w-0 flex-1">
        <FadeLabel className="font-medium">{title}</FadeLabel>
        <div className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
          {session.gitBranch != null && (
            <FadeLabel className="max-w-1/2" data-testid="external-session-branch">
              {session.gitBranch}
            </FadeLabel>
          )}
          {session.gitBranch != null && worktree !== null && <span>·</span>}
          {worktree !== null && (
            <FadeLabel tooltip={session.cwd} className="font-mono" data-testid="external-session-worktree">
              {worktree}
            </FadeLabel>
          )}
        </div>
        <FieldMessage error={error} />
      </div>

      <RowActions>
        <Button
          data-testid="import-session-btn"
          variant="ghost"
          size="xs"
          busy={isThis}
          disabled={importing !== null}
          onClick={() => onImport(session)}
        >
          {error ? 'Try again' : 'Import'}
        </Button>
      </RowActions>
      <span className="shrink-0 py-0.5 text-xs text-muted-foreground">{relativeIso(session.modifiedAt)}</span>
    </div>
  );
}
