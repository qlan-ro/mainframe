import { createContext, useState, type ReactNode } from 'react';
import { Bot } from 'lucide-react';
import { ActivitySpinner } from './ActivitySpinner';
import { isOngoing, type ActivityEntry } from './activity-model';
import { PanelRow } from './PanelSection';

function siblings(entries: readonly ActivityEntry[]) {
  const byMessage = new Map<string, ActivityEntry[]>();
  for (const entry of entries) {
    const id = entry.source?.messageId;
    if (!id || entry.source?.approximate || !['subagent', 'delegated'].includes(entry.kind)) continue;
    const group = byMessage.get(id) ?? [];
    group.push(entry);
    byMessage.set(id, group);
  }
  for (const [id, rows] of byMessage) {
    if (new Set(rows.map((row) => row.source?.toolCallId)).size < 2) byMessage.delete(id);
  }
  return byMessage;
}

export function activityGroups(rows: ActivityEntry[], entries: readonly ActivityEntry[], ongoing: boolean) {
  const byMessage = siblings(entries);
  const seen = new Set<string>();
  return rows.flatMap((row) => {
    const id = row.source?.messageId;
    const group = id && byMessage.get(id);
    if (!id || !group || group.length < 2 || !group.includes(row)) return [[row]];
    if (seen.has(id) || ongoing !== group.some((item) => isOngoing(item.state))) return [];
    seen.add(id);
    return [group];
  });
}

/** Set for the rows of an open batch: they stand under its name, without an icon each. */
export const InBatch = createContext(false);

function BatchValue({ rows }: { rows: ActivityEntry[] }) {
  const count = (state: ActivityEntry['state']) => rows.filter((row) => row.state === state).length;
  const [needs, failed] = [count('needs-you'), count('failed')];
  const done = rows.filter((row) => !isOngoing(row.state)).length;
  return (
    <>
      {count('running') > 0 && <ActivitySpinner />}
      {needs > 0 && (
        <span className="font-medium text-warning">
          {needs} {needs === 1 ? 'needs' : 'need'} you
        </span>
      )}
      {needs > 0 && failed > 0 && '·'}
      {failed > 0 && <span className="text-fail">{failed} failed</span>}
      {needs + failed === 0 && `${done} of ${rows.length} done`}
    </>
  );
}

export function ActivityBatch({ rows, children }: { rows: ActivityEntry[]; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <PanelRow
        data-testid={'session-panel-agents-' + rows[0]!.id}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        unfolds
        icon={<Bot />}
        label={rows.length + ' agents'}
        value={<BatchValue rows={rows} />}
      />
      {open && <InBatch value>{children}</InBatch>}
    </>
  );
}

export function glance(groups: ActivityEntry[][]) {
  const needs = groups.filter((group) => group.some((row) => row.state === 'needs-you'));
  if (needs.length) return needs;
  return groups
    .filter((group) => group.some((row) => row.state === 'running'))
    .sort((a, b) => Math.max(...b.map((r) => r.startedAt)) - Math.max(...a.map((r) => r.startedAt)))
    .slice(0, 1);
}
