import { StateRow } from '@/features/shared/StateRow';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Segmented } from '@/components/ui/segmented';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { workerInSentence } from '@/lib/daemon/local-target';
import { requestConfirm } from '@/lib/confirm-bridge';
import { describe, groups, previewGroup, removeRows, total, type Group } from './history-limits';
import { scopes } from './history-cleanup';

import { Age, Daily, notes, type Context } from './HistoryLimits';
type Rows = Awaited<ReturnType<typeof previewGroup>>;
function usePreview(port: number, days: number) {
  const [data, setData] = useState<Rows[]>();
  const [error, setError] = useState(false);
  const [seq, setSeq] = useState(0);
  useEffect(() => {
    let live = true;
    void Promise.all(groups.map((group) => previewGroup(port, group, days))).then(
      (rows) => {
        if (live) setData(rows);
      },
      () => {
        if (live) setError(true);
      },
    );
    return () => {
      live = false;
    };
  }, [port, days, seq]);
  return {
    data,
    error,
    refresh() {
      setData(undefined);
      setError(false);
      setSeq((n) => n + 1);
    },
  };
}

type ManualProps = Context & { done: (message: string) => void; close: () => void };
function useManual({ port, id, done }: ManualProps) {
  const [days, setDays] = useState(90);
  const [selected, setSelected] = useState<Group[]>([]);
  const [busy, setBusy] = useState(false);

  const { data, error, refresh } = usePreview(port, days);
  const rows = groups.flatMap((g, i) => (selected.includes(g) ? (data?.[i] ?? []) : []));
  const n = total(rows);
  async function submit(anchor: HTMLElement) {
    setBusy(true);

    try {
      const title = 'Delete ' + describe(rows) + '?';
      const remove = () =>
        removeRows(port, id, days, rows).catch(() => {
          refresh();
          throw new Error('The cleanup stopped. Some of this may be gone already.');
        });
      if (
        !(await requestConfirm({
          anchor,
          worker: id,
          title,
          body:
            'Across all projects on ' +
            workerInSentence(getActiveDaemon().label) +
            ', older than ' +
            days +
            ' days. You cannot undo this.',
          action: remove,
          pendingLabel: 'Deleting…',
          confirmLabel: 'Delete history',
          destructive: true,
          testid: 'cleanup-confirm',
        }))
      )
        return;
      done('Deleted ' + describe(rows) + '.');
    } finally {
      setBusy(false);
    }
  }
  return { days, setDays, selected, setSelected, busy, data, error, refresh, rows, n, submit };
}
function Counts({ state }: { state: ReturnType<typeof useManual> }) {
  const { error, data, refresh, selected, setSelected, busy } = state;
  return (
    <>
      {error ? (
        <StateRow
          state="failed"
          message="Couldn’t count the history"
          reason="Mainframe didn’t answer"
          onRetry={refresh}
          testId="cleanup-retry"
        />
      ) : !data ? (
        <StateRow state="loading" message="Loading the counts…" onRetry={refresh} testId="cleanup-loading-retry" />
      ) : (
        <div className="divide-y border-y">
          {groups.map((g, i) => {
            const count = total(data[i] ?? []);
            if (g === 'ended' && !count) return null;
            return (
              <label key={g} className="flex items-center gap-2 py-2">
                <Checkbox
                  data-testid={'cleanup-' + g}
                  aria-label={scopes[g]}
                  checked={selected.includes(g)}
                  disabled={!count || busy}
                  onCheckedChange={(v) => setSelected(v ? [...selected, g] : selected.filter((s) => s !== g))}
                />
                <span className="flex-1">
                  {scopes[g]}
                  <small className="block text-meta text-muted-foreground">{notes[g]}</small>
                </span>
                {count}
              </label>
            );
          })}
        </div>
      )}
    </>
  );
}
function Manual(props: ManualProps) {
  const state = useManual(props);
  const { close } = props;
  const { days, setDays, setSelected, busy, refresh, rows, n, submit } = state;
  return (
    <>
      <div className="flex items-center justify-between">
        Older than
        <Age
          label="Older than"
          value={days}
          change={(d) => {
            setDays(d);
            setSelected([]);
            refresh();
          }}
          disabled={busy}
          testId="cleanup-days"
        />
      </div>
      <Counts state={state} />
      {n > 0 && <p>This deletes {describe(rows)}. You can’t undo it.</p>}

      <DialogFooter className="flex-row justify-end">
        <Button variant="outline" data-testid="cleanup-cancel" disabled={busy} onClick={close}>
          Cancel
        </Button>
        <Button
          variant="destructive"
          data-testid="cleanup-delete"
          disabledReason={n ? undefined : 'Choose what to delete first'}
          busy={busy}
          onClick={(event) => void submit(event.currentTarget)}
        >
          Delete {n} {n === 1 ? 'item' : 'items'}…
        </Button>
      </DialogFooter>
    </>
  );
}

const scheduleOptions = [
  { id: 'now', label: 'Delete now', testId: 'cleanup-now' },
  { id: 'daily', label: 'Keep history', testId: 'cleanup-daily' },
] as const;
export function HistoryCleanup({ port }: { port: number }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [mode, setMode] = useState<'now' | 'daily'>('now');
  const { id, label } = getActiveDaemon();
  return (
    <div className="flex items-center justify-between gap-3 py-3 text-body">
      <div>
        Clean up history
        <p className="text-meta text-muted-foreground" role={message ? 'status' : undefined}>
          {message || 'Delete old sessions, automation runs and completed tasks.'}
        </p>
      </div>
      <Button
        variant="outline"
        data-testid="cleanup-preview"
        onClick={() => {
          setMode('now');
          setOpen(true);
        }}
      >
        Clean up…
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          showCloseButton={mode === 'daily'}
          className="max-h-[90vh] gap-4 overflow-auto text-body sm:max-w-md"
        >
          <DialogTitle>Clean up history</DialogTitle>
          <DialogDescription>
            Across all projects on {workerInSentence(label)}. Open, busy and pinned sessions and unsent drafts in this
            app stay. Files, worktrees and provider transcripts stay on disk.
          </DialogDescription>
          <Segmented label="Cleanup schedule" options={scheduleOptions} value={mode} onChange={setMode} />
          {mode === 'now' ? (
            <Manual
              port={port}
              id={id}
              close={() => setOpen(false)}
              done={(m) => {
                setMessage(m);
                setOpen(false);
              }}
            />
          ) : (
            <Daily port={port} id={id} />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
