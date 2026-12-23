import { Button } from '@/components/ui/button';
import { problemText } from '@/features/credentials/problems';
import { Warning } from '@/features/credentials/Warning';

const Code = ({ children }: { children: string }) => (
  <code className="rounded-sm bg-muted px-1 py-0.5 font-mono text-xs text-foreground">{children}</code>
);

/** Another key controls the worker. Nothing here is usable until the person decides which key should. */
export function OtherKey({ worker, local, onRetry }: { worker: string; local: boolean; onRetry: () => void }) {
  const where = local ? 'this Mac' : worker;
  return (
    <div className="grid gap-4" data-testid="credentials-other-key">
      <Warning testId="credentials-other-key-warning" title={`Another key controls the credentials on ${where}`}>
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
        <ol className="list-decimal space-y-1.5 pl-5 marker:text-muted-foreground">
          <li>Quit Mainframe{!local && ` on ${worker}`}.</li>
          <li>
            Create an empty file named <Code>reset-credential-signing-key</Code> in <Code>~/.mainframe</Code>
            {!local && ` on ${worker}`}. If you moved the data folder, put it there.
          </li>
          <li>Start Mainframe again{local ? '' : ' there, then check again here'}.</li>
        </ol>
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

/** Why changes can't be approved from here. Looking and removing still work. */
export function CannotApprove({ problem, worker }: { problem: unknown; worker: string }) {
  return (
    <Warning testId="credentials-cannot-approve" title="You can look and remove, but not change">
      {problemText(problem, worker)}
    </Warning>
  );
}
