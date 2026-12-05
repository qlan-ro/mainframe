/**
 * Pure AND-match filter over the in-memory thread list.
 * All active filter dimensions must match (project ∧ status ∧ tags ∧ synthetic).
 *
 * has-pr and has-worktree are client-only synthetic checks — not sent to
 * the server (D7).
 *
 * selectedSynthetic is typed Set<SyntheticTag> from @qlan-ro/mainframe-types.
 * No local literal-union re-declaration.
 */
import type { SyntheticTag } from '@qlan-ro/mainframe-types';
import type { SessionItem } from '../view-model/chat-to-thread-custom';
import { sessionStatus, type SessionStatus } from '../view-model/session-status';

/** Which sessions the filter menu's "Show" group keeps. */
export type StatusFilter = 'all' | Exclude<SessionStatus, 'idle'>;

export interface SessionFilters {
  /** Project scope; empty = all projects. */
  filterProjectIds: ReadonlySet<string>;
  statusFilter: StatusFilter;
  selectedTags: Set<string>;
  selectedSynthetic: Set<SyntheticTag>;
}

function matchesTags(item: SessionItem, selectedTags: Set<string>): boolean {
  for (const tag of selectedTags) {
    if (!item.custom.tags.includes(tag)) return false;
  }
  return true;
}

function matchesSynthetic(item: SessionItem, selectedSynthetic: Set<SyntheticTag>): boolean {
  if (selectedSynthetic.has('has-pr') && item.custom.detectedPrs.length === 0) return false;
  if (selectedSynthetic.has('has-worktree') && item.custom.worktreePath === undefined) return false;
  return true;
}

export function matchesProjectScope(item: SessionItem, projectIds: ReadonlySet<string>): boolean {
  return projectIds.size === 0 || item.custom.noProject || projectIds.has(item.custom.projectId);
}

export function applySessionFilters(items: SessionItem[], f: SessionFilters): SessionItem[] {
  return items.filter((item) => {
    if (!matchesProjectScope(item, f.filterProjectIds)) return false;
    if (f.statusFilter !== 'all' && sessionStatus(item.custom) !== f.statusFilter) return false;
    if (!matchesTags(item, f.selectedTags)) return false;
    if (!matchesSynthetic(item, f.selectedSynthetic)) return false;
    return true;
  });
}
