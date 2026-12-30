import type { CredentialStatus } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { blockedText, problemCode } from '@/features/credentials/problems';
import { Warning } from '@/features/credentials/Warning';
import { isPersonalSsh } from '@/features/daemon/personal-worker';

const Code = ({ children }: { children: string }) => (
  <code className="rounded-sm bg-muted px-1 py-0.5 font-mono text-xs text-foreground">{children}</code>
);

const RESET_FILE = 'reset-credential-signing-key';
const STEPS = 'list-decimal space-y-1.5 pl-5 marker:text-muted-foreground';

function ResetInApp({ worker, local }: { worker: string; local: boolean }) {
  return (
    <ol className={STEPS}>
      <li>Quit Mainframe{!local && ` on ${worker}`}.</li>
      <li>
        Create an empty file named <Code>{RESET_FILE}</Code> in <Code>~/.mainframe</Code>
        {!local && ` on ${worker}`}. If you moved the data folder, put it there.
      </li>
      <li>Start Mainframe again{local ? '' : ' there, then check again here'}.</li>
    </ol>
  );
}

/** Such a worker runs as a service with a data folder of its own, so there is no app to quit. */
function ResetOverSsh({ worker }: { worker: string }) {
  return (
    <ol className={STEPS}>
      <li>
        On {worker}, create an empty file named <Code>{RESET_FILE}</Code> in{' '}
        <Code>~/.mainframe-personal-worker/data</Code>.
      </li>
      <li>
        Run <Code>systemctl --user restart mainframe-personal-worker-daemon</Code> there. This stops every agent working
        on it. Without systemd, restart the computer and connect to it again.
      </li>
      <li>Check again here.</li>
    </ol>
  );
}

/** Another key controls the worker. Nothing here is usable until the person decides which key should. */
export function OtherKey({ worker, workerId, onRetry }: { worker: string; workerId: string; onRetry: () => void }) {
  const local = workerId === 'local';
  const where = local ? 'this Mac' : worker;
  return (
    <div className="grid gap-4" data-testid="credentials-other-key">
      <Warning quiet testId="credentials-other-key-warning" title={`Another key controls the credentials on ${where}`}>
        {local
          ? 'Mainframe made it earlier or under another user, or something else registered it. '
          : 'Another Mac probably set this worker up. Use that Mac to change its credentials. '}
        Until that is settled, this Mac shows and approves nothing here.
      </Warning>
      <section className="grid gap-2 text-sm">
        <h2 className="font-semibold">Give control to this Mac</h2>
        <p className="text-muted-foreground">
          Do this if the key is lost or you don’t know whose it is. Credentials and their values stay. Everyone loses
          access until you approve it again.
        </p>
        {isPersonalSsh(workerId) ? <ResetOverSsh worker={worker} /> : <ResetInApp worker={worker} local={local} />}
        <p className="text-muted-foreground">
          If you don’t know who had the other key, look through every credential afterwards. It could have changed them.
        </p>
      </section>
      <Button
        variant="outline"
        size="sm"
        className="justify-self-start"
        data-testid="credentials-check-again"
        onClick={onRetry}
      >
        Check again
      </Button>
    </div>
  );
}

interface CannotApproveProps {
  problem: unknown;
  status: CredentialStatus;
  worker: string;
  onRetry: () => void;
}

/** Why changes can't be approved from here. Looking and removing still work. */
export function CannotApprove({ problem, status, worker, onRetry }: CannotApproveProps) {
  return (
    <Warning quiet testId="credentials-cannot-approve" title="You can look and remove, but not change">
      <p>{blockedText(problem, worker, status)}</p>
      {problemCode(problem) !== 'mac_only' && (
        <Button variant="outline" size="sm" className="mt-2" data-testid="credentials-signer-retry" onClick={onRetry}>
          Check again
        </Button>
      )}
    </Warning>
  );
}
