import type { SessionFilters, Status } from '@/store/session-filters';
import type { ChatState, LinkedTreeRow } from '../../projects/project-tree';
import type { SessionItem } from '../view-model/chat-to-thread-custom';
import { applySessionFilters } from './apply-session-filters';

export const statuses = [
  { id: 'needs-you', label: 'Needs you' },
  { id: 'unread', label: 'Unread' },
  { id: 'running', label: 'Running' },
] as const;
export const syntheticLabels = { 'has-pr': 'Has a PR', 'has-worktree': 'Has a worktree' };

/** The filters in force, and whether a worker's tag is deleted (`useAppliedFilters`). */
export type AppliedFilters = SessionFilters & { tagDeleted: (worker: string, tag: string) => boolean };

export function filterNames({ statuses: selected, selectedTags, selectedSynthetic }: SessionFilters) {
  return [
    ...statuses.filter((s) => selected.has(s.id)).map((s) => s.label),
    ...selectedTags,
    ...[...selectedSynthetic].map((id) => syntheticLabels[id]),
  ];
}

const everyProject = new Set<string>();

export function matching<T>(
  rows: T[],
  filters: AppliedFilters,
  item: (row: T) => SessionItem,
  state: (row: T) => ChatState,
  worker: (row: T) => string,
) {
  const { statuses, selectedTags, selectedSynthetic, tagDeleted } = filters;
  const tags = [...selectedTags];
  const tagged =
    selectedTags.size || selectedSynthetic.size
      ? new Set(
          applySessionFilters(rows.map(item), {
            filterProjectIds: everyProject,
            statusFilter: 'all',
            selectedTags,
            selectedSynthetic,
          }),
        )
      : null;
  return rows.filter((row) => {
    if (tagged && !tagged.has(item(row))) return false;
    if (tags.some((tag) => tagDeleted(worker(row), tag))) return false;
    const status = state(row);
    return !statuses.size || (status !== 'idle' && statuses.has(status));
  });
}

export function matchingWorkers(linked: Map<string, LinkedTreeRow[]>, filters: AppliedFilters) {
  return new Map(
    [...linked].map(([id, rows]) => [
      id,
      matching(
        rows.filter((r) => r.session),
        filters,
        (r) => r.session!.item,
        (r) => r.state,
        (r) => r.session!.workerId,
      ),
    ]),
  );
}

export function statusCounts(states: ChatState[]) {
  const counts: Record<Status, number> = { 'needs-you': 0, unread: 0, running: 0 };
  for (const state of states) if (state !== 'idle') counts[state]++;
  return counts;
}
