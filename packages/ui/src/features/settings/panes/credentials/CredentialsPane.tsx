import { Button } from '@/components/ui/button';
import { problemText } from '@/features/credentials/problems';
import { useActiveWorkerId, workerLabel } from '@/features/projects/placement/worker-client';
import { isWorkspace } from '@/lib/daemon/workspace';
import { CredentialManager } from './CredentialManager';
import { OtherKey } from './SignerNotice';
import { useCredentials } from './use-credentials';

export function CredentialsPane({ port }: { port: number }) {
  const workerId = useActiveWorkerId();
  return (
    <div className="flex min-w-0 flex-col gap-5" data-testid="settings-pane-credentials">
      {isWorkspace(workerId) ? (
        <p className="text-sm text-muted-foreground" data-testid="credentials-project-worker">
          A project worker belongs to the whole team, so it holds no personal credentials. Choose one of your own
          workers.
        </p>
      ) : (
        <>
          <p className="max-w-xl text-sm text-muted-foreground">
            Passwords, tokens and keys that agents may use without seeing them. You approve every new use in a separate
            window.
          </p>
          <WorkerCredentials key={workerId} port={port} workerId={workerId} />
        </>
      )}
    </div>
  );
}

function WorkerCredentials({ port, workerId }: { port: number; workerId: string }) {
  const { state, reload, retry } = useCredentials(port, workerId);
  const worker = workerLabel(workerId);
  switch (state.phase) {
    case 'loading':
      return (
        <p role="status" className="text-sm text-muted-foreground">
          Loading credentials…
        </p>
      );
    case 'failed':
      return (
        <div role="alert" className="grid gap-2 text-sm" data-testid="credentials-failed">
          <p className="text-fail">{problemText(state.error, worker)}</p>
          <Button
            variant="outline"
            size="sm"
            className="justify-self-start"
            data-testid="credentials-retry"
            onClick={retry}
          >
            Retry
          </Button>
        </div>
      );
    case 'other_key':
      return <OtherKey worker={worker} local={workerId === 'local'} onRetry={retry} />;
    case 'ready':
      return <CredentialManager data={state.data} port={port} workerId={workerId} worker={worker} onChanged={reload} />;
  }
}
