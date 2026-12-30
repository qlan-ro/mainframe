import { createContext, useRef, useState, type ReactNode } from 'react';
import { ActivitySpinner } from './ActivitySpinner';
import { isOngoing, type ActivityEntry } from './activity-model';
import { PanelRow } from './PanelSection';
import { useFocusLoss } from './use-row-focus';

const isAgent = ({ kind }: ActivityEntry) => kind === 'subagent' || kind === 'delegated';
const messageOf = ({ source }: ActivityEntry) => (source?.approximate ? undefined : source?.messageId);

/**
 * Puts the agents of a list into one group, at the place of the first. Agents that one message
 * started stay in the list of what runs until the last of them ends.
 */
export function activityGroups(rows: ActivityEntry[], entries: readonly ActivityEntry[], ongoing: boolean) {
  const agents = entries.filter(isAgent);
  const live = new Set(agents.filter(({ state }) => isOngoing(state)).map(messageOf));
  live.delete(undefined);
  const group = [...new Set([...rows.filter(isAgent), ...agents])].filter(
    (row) => (isOngoing(row.state) || live.has(messageOf(row))) === ongoing,
  );
  return rows.flatMap((row) => {
    if (!isAgent(row)) return [[row]];
    return row === group[0] ? [group] : [];
  });
}

/** Set for the rows of an open batch. */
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

interface ActivityBatchProps {
  rows: ActivityEntry[];
  startsOpen: boolean;
  /** The group is going away with the focus on it: one agent is left, or none. */
  onFocusLost: (id: string) => void;
  children: ReactNode;
}

export function ActivityBatch({ rows, startsOpen, onFocusLost, children }: ActivityBatchProps) {
  const [open, setOpen] = useState(startsOpen);
  const ref = useRef<HTMLButtonElement>(null);
  useFocusLoss(ref, () => onFocusLost(rows[0]!.id));
  return (
    <>
      <PanelRow
        ref={ref}
        data-testid="session-panel-agents"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        unfolds
        label={rows.length + ' agents'}
        value={<BatchValue rows={rows} />}
      />
      {open && (
        <div role="group" aria-label={`${rows.length} agents`} className="ml-4 border-l border-border">
          <InBatch value>{children}</InBatch>
        </div>
      )}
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
