/** Files that can hold passwords or keys, and the new ones the person keeps out of the move. */
import type { ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { MoveReview } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { workerInSentence } from '@/lib/daemon/local-target';
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button, RowActions } from '@/components/ui/button';
import { Section } from './ListSection';
import { secretFiles } from './review-rules';

type Git = MoveReview['git'];

function SecretAlert({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <Alert className="border-warning-border bg-warning-surface" data-testid="hand-off-secrets">
      <TriangleAlert className="text-warning" />
      <AlertTitle className="line-clamp-none">{title}</AlertTitle>
      <AlertDescription className="text-foreground">{children}</AlertDescription>
      {action}
    </Alert>
  );
}

/** For the recipient, who already has the files. */
export function ArrivedSecrets({ git }: { git: Git }) {
  const { all } = secretFiles(git);
  if (!all) return null;
  return (
    <SecretAlert title={`${all} came along`}>
      It can hold passwords or keys. Your agent will be able to read it.
    </SecretAlert>
  );
}

/** New files the person leaves behind. */
export interface Keeping {
  files: string[];
  /** The worker they stay on. */
  where: string;
  keepHere: (paths: string[]) => void;
  letGo: (path: string) => void;
}

export function Secrets({ git, keeping, checking }: { git: Git; keeping?: Keeping; checking: boolean }) {
  const { fresh, freshText, rest } = secretFiles(git, keeping?.files);
  const one = fresh.length === 1;
  return (
    <>
      {fresh.length > 0 && (
        <SecretAlert
          title={`${freshText} would go along`}
          action={
            keeping && (
              <AlertAction>
                <Button
                  variant="outline"
                  busy={checking}
                  onClick={() => keeping.keepHere(fresh)}
                  data-testid="hand-off-keep-here"
                >
                  Keep {one ? 'it' : 'them'} here
                </Button>
              </AlertAction>
            )
          }
        >
          {one ? 'It' : 'They'} can hold passwords or keys.
        </SecretAlert>
      )}
      {rest && (
        <SecretAlert title={`${rest} would go along`}>
          That can include passwords or keys. Only new files can stay behind. Take this out of your changes and unpushed
          commits first.
        </SecretAlert>
      )}
    </>
  );
}

export function KeptHere({ keeping, checking }: { keeping: Keeping; checking: boolean }) {
  const { files, where, letGo } = keeping;
  if (!files.length) return null;
  return (
    <div className="flex min-w-0 flex-col gap-1" data-testid="hand-off-kept">
      <Section
        title="Kept here by you"
        list={{ total: files.length, items: files }}
        render={(file) => (
          <span className="group flex min-w-0 items-center gap-2">
            <span className="min-w-0">{file}</span>
            <RowActions>
              <Button
                variant="ghost"
                size="xs"
                className="font-sans"
                aria-label={`Undo keeping ${file} here`}
                disabled={checking}
                onClick={() => letGo(file)}
                data-testid={`hand-off-kept-undo-${file}`}
              >
                Undo
              </Button>
            </RowActions>
          </span>
        )}
      />
      <p className="text-xs text-muted-foreground">
        {files.length === 1 ? 'It stays' : 'They stay'} in this chat’s folder on {workerInSentence(where)}.
      </p>
    </div>
  );
}
