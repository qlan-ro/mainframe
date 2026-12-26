import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { useIsConnected } from '@/app/ConnectionStatusContext';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useUnreadStore } from '@/store/unread-store';
import { useColumnGuest } from '../sessions/new-thread/column-guest';
import { useStoppedMoves } from '../session-moves/moves';
import { useIsSelectionElsewhere } from '../sessions/navigation-turn';
import type { SidebarProject } from '../sessions/sidebar/sidebar-projects';
import { linkedByProject, useLinkedChats } from '../sessions/sidebar/linked-chats';
import type { SessionGroupResult, SortMode } from '../sessions/view-model/group-sessions';
import { isSessionUnread } from '../sessions/view-model/session-unread';
import { useDirectoryEntries } from './bot-directory';
import { isActive, NO_PROJECT, projectTree, type LinkedTreeRow, type ProjectGroup } from './project-tree';

/** Filters are about the person's own sessions. Each worker's rows were filtered where they were made. */
const ownSessions = (linked: ReadonlyMap<string, readonly LinkedTreeRow[]>) =>
  new Map([...linked].map(([id, rows]) => [id, rows.filter((row) => row.session)]));
const allOpen = (projects: readonly SidebarProject[]) =>
  Object.fromEntries([...projects.map((p) => p.id), NO_PROJECT].map((id) => [id, false]));

/**
 * Follows the open chat. One opened from a folded project's short list stays in
 * that list while it is open; one opened from anywhere else unfolds its project.
 * A new session unfolds its project once its first message is sent. The chat restored at launch moves no fold.
 */
function useFollowOpenChat(groups: readonly ProjectGroup[], active: string | undefined, hold: (key?: string) => void) {
  const settled = useRef<string | undefined>(undefined);
  const restored = useRef(false);
  const thread = useAuiState((s) => s.threadListItem?.id);
  const draft = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (active == null) draft.current = thread;
    if (active === settled.current) return;
    if (active == null) {
      settled.current = undefined;
      hold(undefined);
      return;
    }
    const group = groups.find((g) => g.open || g.current || g.rows.some((row) => isActive(row, active)));
    if (!group) return;
    settled.current = active;
    const started = thread !== undefined && thread === draft.current;
    hold(group.folded ? group.rows.find((row) => isActive(row, active))?.key : undefined);
    if (group.folded && (started || (restored.current && group.current && !group.current.bot)))
      useSidebarPrefs.getState().setFolded(group.id, false);
    restored.current = true;
  }, [groups, active, thread, hold]);
}

export function useProjectTree(
  projects: readonly SidebarProject[],
  groups: SessionGroupResult[],
  sort: SortMode,
  filtered: boolean,
  draft?: { projectId: string | null },
) {
  const entries = useDirectoryEntries();
  const sources = useLinkedChats((s) => s.sources);
  const unread = useUnreadStore((s) => s.unread);
  const connected = useIsConnected();
  const stoppedOf = useStoppedMoves();
  const folded = useSidebarPrefs((s) => s.folded);
  const pinnedProjects = useSidebarPrefs((s) => s.pinnedProjects);
  const hiddenProjects = useSidebarPrefs((s) => s.hiddenProjects);
  const activityInFolded = useSidebarPrefs((s) => s.activityInFolded);
  const active = useAuiState((s) => s.threadListItem?.remoteId);
  const guest = useColumnGuest();
  const drafting = draft !== undefined;
  const draftProject = draft?.projectId;
  const shown = useIsSelectionElsewhere(active) ? undefined : active;
  const [held, setHeld] = useState<string>();
  const linked = useMemo(() => linkedByProject(sources), [sources]);
  const bots = useMemo(() => new Map([...entries].map(([id, entry]) => [id, entry.data?.bots ?? []])), [entries]);
  const tree = useMemo(() => {
    const tree = projectTree({
      projects,
      groups,
      bots,
      linked: filtered ? ownSessions(linked) : linked,
      prefs: { folded: filtered ? allOpen(projects) : folded, pinnedProjects, hiddenProjects, activityInFolded },
      isUnread: (item) => isSessionUnread(item, unread),
      isOffline: () => !connected,
      isStopped: (item) => stoppedOf(item) !== undefined,
      active: shown,
      held,
      guest: guest?.row,
      draft: drafting ? { projectId: draftProject ?? null } : undefined,
      byTime: sort === 'recent' || sort === 'project',
    });
    return filtered ? tree.filter((group) => !group.empty || group.draft) : tree;
  }, [
    projects,
    groups,
    bots,
    linked,
    folded,
    pinnedProjects,
    hiddenProjects,
    activityInFolded,
    unread,
    connected,
    stoppedOf,
    shown,
    held,
    guest?.row,
    drafting,
    draftProject,
    sort,
    filtered,
  ]);
  useFollowOpenChat(tree, active, setHeld);
  return tree;
}
