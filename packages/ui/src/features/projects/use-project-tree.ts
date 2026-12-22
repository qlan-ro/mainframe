import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import type { Project } from '@qlan-ro/mainframe-types';
import { useIsConnected } from '@/app/ConnectionStatusContext';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useUnreadStore } from '@/store/unread-store';
import { linkedByProject, useLinkedChats } from '../sessions/sidebar/linked-chats';
import type { SessionGroupResult, SortMode } from '../sessions/view-model/group-sessions';
import { isSessionUnread } from '../sessions/view-model/session-unread';
import { useDirectoryEntries } from './bot-directory';
import { isActive, NO_PROJECT, projectTree, type ProjectGroup } from './project-tree';

const NONE = new Map<string, never[]>();
const allOpen = (projects: readonly Project[]) =>
  Object.fromEntries([...projects.map((p) => p.id), NO_PROJECT].map((id) => [id, false]));

/**
 * Follows the open chat. One opened from a folded project's short list stays in
 * that list while it is open; one opened from anywhere else unfolds its project.
 * The chat restored at launch moves no fold.
 */
function useFollowOpenChat(groups: readonly ProjectGroup[], active: string | undefined, hold: (key?: string) => void) {
  const settled = useRef<string | undefined>(undefined);
  const restored = useRef(false);
  useEffect(() => {
    if (active === settled.current) return;
    if (active == null) {
      settled.current = undefined;
      hold(undefined);
      return;
    }
    const group = groups.find((g) => g.open || g.current || g.rows.some((row) => isActive(row, active)));
    if (!group) return;
    settled.current = active;
    hold(group.folded ? group.rows.find((row) => isActive(row, active))?.key : undefined);
    if (restored.current && group.folded && group.current && !group.current.bot)
      useSidebarPrefs.getState().setFolded(group.id, false);
    restored.current = true;
  }, [groups, active, hold]);
}

export function useProjectTree(
  projects: readonly Project[],
  groups: SessionGroupResult[],
  sort: SortMode,
  filtered: boolean,
) {
  const entries = useDirectoryEntries();
  const sources = useLinkedChats((s) => s.sources);
  const unread = useUnreadStore((s) => s.unread);
  const connected = useIsConnected();
  const folded = useSidebarPrefs((s) => s.folded);
  const pinnedProjects = useSidebarPrefs((s) => s.pinnedProjects);
  const hiddenProjects = useSidebarPrefs((s) => s.hiddenProjects);
  const activityInFolded = useSidebarPrefs((s) => s.activityInFolded);
  const active = useAuiState((s) => s.threadListItem?.remoteId);
  const [held, setHeld] = useState<string>();
  const linked = useMemo(() => linkedByProject(sources), [sources]);
  const bots = useMemo(() => new Map([...entries].map(([id, entry]) => [id, entry.data?.bots ?? []])), [entries]);
  const tree = useMemo(() => {
    const tree = projectTree({
      projects,
      groups,
      bots,
      linked: filtered ? NONE : linked,
      prefs: { folded: filtered ? allOpen(projects) : folded, pinnedProjects, hiddenProjects, activityInFolded },
      isUnread: (item) => isSessionUnread(item, unread),
      isOffline: () => !connected,
      active,
      held,
      byTime: sort === 'recent' || sort === 'project',
    });
    return filtered ? tree.filter((group) => !group.empty) : tree;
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
    active,
    held,
    sort,
    filtered,
  ]);
  useFollowOpenChat(tree, active, setHeld);
  return tree;
}
