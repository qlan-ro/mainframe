import { useState } from 'react';
import { ShieldQuestionIcon, SquareIcon } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { errorText, type BotDecision, type BotPermission, type BotSession } from './types';

export type RunActions = {
  stop: () => Promise<void>;
  decide: (permissionId: string, decision: BotDecision) => Promise<void>;
};

type Props = RunActions & { session: BotSession; initiator: boolean; starter: string };

function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(action: () => Promise<void>, fallback: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (failure) {
      setError(errorText(failure, fallback));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

function PermissionCard({
  ask,
  busy,
  answer,
}: {
  ask: BotPermission;
  busy: boolean;
  answer: (d: BotDecision) => void;
}) {
  return (
    <div
      className="flex flex-wrap items-center gap-2 rounded-md border border-warning-border bg-warning-surface p-2.5 text-sm"
      data-testid="shared-bot-permission"
    >
      <ShieldQuestionIcon className="size-4 shrink-0 text-warning" aria-hidden="true" />
      <span className="min-w-0 flex-1 break-words text-foreground">Allow {ask.toolName} to run once?</span>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => answer('deny')}>
        Deny
      </Button>
      <Button size="sm" disabled={busy} onClick={() => answer('allow')}>
        Allow once
      </Button>
    </div>
  );
}

export function RunControls({ session, initiator, starter, stop, decide }: Props) {
  const { busy, error, run } = useAction();
  if (!initiator) {
    if (!session.waiting) return null;
    return (
      <p role="status" className="text-meta text-muted-foreground" data-testid="shared-bot-waiting">
        Waiting for {starter} to answer a request from the bot.
      </p>
    );
  }
  const ask = session.permission;
  if (!session.running && !ask) return null;
  const answer = (decision: BotDecision) =>
    void (ask && run(() => decide(ask.id, decision), 'Couldn’t send your answer. Try again.'));
  return (
    <div className="grid gap-2" data-testid="shared-bot-controls">
      {ask && <PermissionCard ask={ask} busy={busy} answer={answer} />}
      {session.waiting && !ask && (
        <p role="status" className="text-meta text-muted-foreground" data-testid="shared-bot-waiting">
          The bot is waiting for an answer that can’t be given here. You can stop the run.
        </p>
      )}
      {error && (
        <Alert variant="fail" data-testid="shared-bot-control-error">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {session.running && (
        <Button
          size="sm"
          variant="destructive"
          className="justify-self-end"
          disabled={busy}
          data-testid="shared-bot-stop"
          onClick={() => void run(stop, 'Couldn’t stop the run. Try again.')}
        >
          <SquareIcon />
          Stop
        </Button>
      )}
    </div>
  );
}
