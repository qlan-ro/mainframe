import { FieldMessage } from '@/components/ui/field-feedback';
import { useEffect, useState, useRef } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { workerInSentence } from '@/lib/daemon/local-target';
import { requestConfirm } from '@/lib/confirm-bridge';
import {
  ages,
  describe,
  groups,
  previewGroup,
  readLimits,
  removeRows,
  result,
  saveLimit,
  total,
  type Group,
} from './history-limits';
import { scopes } from './history-cleanup';
export type Context = { port: number; id: string };
export const notes: Partial<Record<Group, string>> = {
  runs: 'Includes sessions whose run is gone.',
  todos: 'Includes their attached files. Tasks linked to issues or other tasks stay.',
};

export function Age({
  label,
  value,
  change,
  testId,
  disabled,
  forever,
}: {
  label: string;
  value: number;
  change: (days: number, anchor: HTMLElement | null) => void;
  testId: string;
  disabled: boolean;
  forever?: boolean;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <Select value={String(value)} onValueChange={(v) => change(Number(v), ref.current)} disabled={disabled}>
      <SelectTrigger ref={ref} aria-label={label} data-testid={testId}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {(forever ? [0, ...ages] : ages).map((n) => (
          <SelectItem data-testid={testId + '-' + n} value={String(n)} key={n}>
            {n ? n + ' days' : 'Forever'}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function useDaily({ port, id }: Context) {
  const [limits, setLimits] = useState(() => readLimits(id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    const update = () => setLimits(readLimits(id));
    window.addEventListener('history-limits', update);
    return () => window.removeEventListener('history-limits', update);
  }, [id]);
  async function change(group: Group, days: number, anchor: HTMLElement | null) {
    setBusy(true);
    setError(false);
    try {
      if (!days) return saveLimit(id, group);
      const rows = await previewGroup(port, group, days);
      const n = total(rows);
      if (
        !(await requestConfirm({
          anchor,
          worker: id,
          title: 'Delete ' + scopes[group].toLowerCase() + ' after ' + days + ' days?',
          body:
            (n ? 'Delete ' + describe(rows) + ' now. ' : 'Nothing to delete now. ') +
            'Then delete older items daily on ' +
            workerInSentence(getActiveDaemon().label) +
            '. You cannot undo this.',
          action: () => removeRows(port, id, days, rows),
          pendingLabel: n ? 'Deleting…' : 'Turning on…',
          destructive: true,
          confirmLabel: n ? 'Delete ' + n + ' and turn on' : 'Turn on',
          testid: 'cleanup-enable',
        }))
      )
        return;
      if (getActiveDaemon().id === id) saveLimit(id, group, result(days, rows));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return { limits, busy, error, change };
}
export function Daily(ctx: Context) {
  const { limits, busy, error, change } = useDaily(ctx);
  return (
    <>
      <p className="text-meta text-muted-foreground">Runs once a day while this app is connected to this worker.</p>
      <div>
        {groups
          .filter((g) => g !== 'ended')
          .map((g) => (
            <div key={g} className="flex items-center justify-between gap-2 py-3">
              <div>
                {scopes[g]}
                <p className={limits[g]?.failed ? 'text-meta text-fail' : 'text-meta text-muted-foreground'}>
                  {limits[g]?.message ?? notes[g]}
                </p>
              </div>
              <Age
                label={scopes[g]}
                value={limits[g]?.days ?? 0}
                forever
                change={(d, anchor) => void change(g, d, anchor)}
                disabled={busy}
                testId={'cleanup-limit-' + g}
              />
            </div>
          ))}
      </div>
      <FieldMessage error={error ? 'Couldn’t save this limit. Check history before trying again.' : undefined} />
    </>
  );
}
