import { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { requestConfirm } from '@/lib/confirm-bridge';
import { cleanup, scopes, type Scope, type Counts } from './history-cleanup';
import { workerInSentence } from '@/lib/daemon/local-target';

function count(n: number, noun: string) {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}

function summary({ runs, todos, chats, archived, delegated }: Counts) {
  const totals = [runs && count(runs, 'run'), todos && count(todos, 'task'), chats && count(chats, 'chat')].filter(
    Boolean,
  );
  if (!totals.length) return 'No eligible records.';
  const detail = [archived && `${archived} archived`, delegated && `${delegated} delegated`].filter(Boolean).join(', ');
  return totals.join(' and ') + (detail ? ` (${detail}).` : '.');
}

function Choice({
  label,
  options,
  value,
  change,
  disabled,
  testId,
}: {
  label: string;
  options: Record<string, string>;
  value: string;
  change: (value: string) => void;
  disabled: boolean;
  testId: string;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </label>
      <Select disabled={disabled} value={value} onValueChange={change}>
        <SelectTrigger id={id} data-testid={testId}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(options).map(([key, title]) => (
            <SelectItem data-testid={testId + '-' + key} key={key} value={key}>
              {title}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function useCleanup(port: number, scope: Scope, days: number) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  function reset() {
    setMessage('');
    setError('');
  }
  async function preview() {
    if (busy) return;
    const target = getActiveDaemon();
    setBusy(true);
    reset();
    try {
      const data = await cleanup(port, scope, days);
      const totals = summary(data);
      setMessage(totals);
      if (!data.chats && !data.runs && !data.todos) return;
      const confirmed = await requestConfirm({
        title: 'Delete this history?',
        body: `${scopes[scope]} older than ${days} days across all projects on ${workerInSentence(target.label)}. ${totals} You cannot undo this.`,
        confirmLabel: 'Delete history',
        destructive: true,
        testid: 'cleanup-confirm',
      });
      if (!confirmed || target.id !== getActiveDaemon().id) return;
      const deleted = await cleanup(port, scope, days, data.preview);
      setMessage('Deleted ' + summary(deleted));
    } catch (reason) {
      setMessage('');
      setError(reason instanceof Error ? reason.message : 'Could not clean up history. Preview again.');
    } finally {
      setBusy(false);
    }
  }
  return { busy, message, error, preview, reset };
}

export function HistoryCleanup({ port }: { port: number }) {
  const [scope, setScope] = useState<Scope>('archived');
  const [days, setDays] = useState('90');
  const action = useCleanup(port, scope, Number(days));
  return (
    <section className="flex flex-col gap-3 border-t border-border py-5">
      <h3 className="text-sm font-semibold text-foreground">Clean up history</h3>
      <p className="text-xs text-muted-foreground">
        Preview old records across all projects on {workerInSentence(getActiveDaemon().label)}. Open, busy and pinned
        chats stay, along with tasks linked to issues or dependencies. Files, worktrees and provider transcripts stay on
        disk.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <Choice
          label="History"
          options={scopes}
          value={scope}
          disabled={action.busy}
          testId="cleanup-scope"
          change={(value) => {
            if (Object.keys(scopes).includes(value)) setScope(value as Scope);
            action.reset();
          }}
        />
        <Choice
          label="Older than"
          options={{ 30: '30 days', 90: '90 days', 180: '180 days', 365: '365 days' }}
          value={days}
          disabled={action.busy}
          testId="cleanup-days"
          change={(value) => {
            setDays(value);
            action.reset();
          }}
        />
        <Button
          variant="outline"
          size="sm"
          data-testid="cleanup-preview"
          disabled={action.busy}
          onClick={() => void action.preview()}
        >
          Preview
        </Button>
      </div>
      <CleanupStatus {...action} />
    </section>
  );
}

function CleanupStatus({ message, error }: { message: string; error: string }) {
  if (error)
    return (
      <p role="alert" className="text-xs text-fail">
        {error}
      </p>
    );
  return message ? (
    <p role="status" className="text-xs text-muted-foreground">
      {message}
    </p>
  ) : null;
}
