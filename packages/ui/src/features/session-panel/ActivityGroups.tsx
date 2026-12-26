import { useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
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

export function ActivityBatch({ rows, children }: { rows: ActivityEntry[]; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const failed = rows.filter((row) => row.state === 'failed').length;
  const needs = rows.filter((row) => row.state === 'needs-you').length;
  const done = rows.filter((row) => !isOngoing(row.state)).length;
  const value =
    [needs && needs + ' needs you', failed && failed + ' failed'].filter(Boolean).join(' · ') ||
    done + ' of ' + rows.length + ' done';
  return (
    <>
      <PanelRow
        data-testid={'session-panel-agents-' + rows[0]!.id}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        smallIcon
        icon={<ChevronRight className={open ? 'rotate-90' : ''} />}
        label={rows.length + ' agents'}
        value={value}
      />
      {open && children}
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
