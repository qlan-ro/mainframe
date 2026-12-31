import { unseenFailure, useReadMarks } from '../sessions/read-marks';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { useIsConnected } from '@/app/ConnectionStatusContext';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useUnreadStore } from '@/store/unread-store';
import { useColumnGuest } from '../sessions/new-thread/column-guest';
import { useStoppedMoves } from '../session-moves/moves';
import { useIsSelectionElsewhere } from '../sessions/navigation-turn';
import type { SidebarProject } from '../sessions/sidebar/sidebar-projects';
import { linkedByProject, useLinkedChats } from '../sessions/sidebar/linked-chats';
import type { SessionGroupResult } from '../sessions/view-model/group-sessions';
import { isSessionUnread } from '../sessions/view-model/session-unread';
import { useWorkerSessions } from '../sessions/runtime/worker-sessions';
import { useDirectoryEntries } from './bot-directory';
import { placeIn, placeNew, useSessionPlaces, type Placed } from '@/store/session-places';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import type { SidebarBot } from './sidebar-bots';
import { isActive, projectTree, type LinkedTreeRow, type PlaceOf, type ProjectGroup } from './project-tree';

import { matching, matchingWorkers } from '../sessions/filter/sidebar-filters';
import { useAppliedFilters } from '../sessions/filter/use-applied-filters';

type Faces = ReadonlyMap<string, readonly SidebarBot[]>;

/** The active worker's bots, by project. What is kept of it stands in for a list that isn't read yet. */
function useOwnBots() {
  const entries = useDirectoryEntries();
  const kept = useWorkerSessions((s) => s.workers[getActiveDaemon().id]?.bots);
  return useMemo(() => {
    const read = [...entries].flatMap(([id, { data }]) => (data ? [[id, data.bots] as const] : []));
    const others = Object.values(kept ?? {}).filter(({ projectId }) => !entries.get(projectId)?.data);
    return new Map([...read, ['kept', others] as const]);
  }, [entries, kept]);
}

function matchingFaces(faces: Faces, filters: ReturnType<typeof useAppliedFilters>): Faces {
  const matches = (bots: readonly SidebarBot[]) =>
    matching(
      bots.filter((bot) => bot.session),
      filters,
      (bot) => bot.session!.item,
      (bot) => bot.state,
      (bot) => bot.session!.workerId,
    );
  return new Map([...faces].map(([id, bots]) => [id, matches(bots)]));
}

const allOpen = (projects: readonly SidebarProject[]) =>
  Object.fromEntries([...projects.map((p) => p.id), NO_PROJECT].map((id) => [id, false]));

/** Keeps the row of the open chat in its folded project, also once the chat is read. Only the person unfolds a project. */
function useHoldOpenChat(
  groups: readonly ProjectGroup[],
  active: string | undefined,
  isBot: boolean,
  hold: (key?: string) => void,
) {
  const settled = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (active === settled.current) return;
    if (active == null) {
      settled.current = undefined;
      hold(undefined);
      return;
    }
    const group = groups.find((g) => g.open || g.rows.some((row) => isActive(row, active)));
    if (!group && !isBot) return;
    settled.current = active;
    hold(group?.folded ? group.rows.find((row) => isActive(row, active))?.key : undefined);
  }, [groups, active, isBot, hold]);
}

/** A teammate's chat keeps the place it was first seen at. */
const SHARED = 'shared';
const sharedRow = ({ key, updatedAt }: LinkedTreeRow): Placed => ({ id: key, custom: { updatedAt } });

function usePlaceOf(linked: ReadonlyMap<string, readonly LinkedTreeRow[]>): PlaceOf {
  const places = useSessionPlaces((s) => s.places);
  useEffect(() => {
    placeNew(
      SHARED,
      [...linked.values()]
        .flat()
        .filter((row) => !row.session)
        .map(sharedRow),
    );
  }, [linked]);
  return useCallback(
    (row) => {
      if (row.kind === 'session') return placeIn(places, getActiveDaemon().id, row.item);
      if (row.session) return placeIn(places, row.session.workerId, row.session.item);
      return placeIn(places, SHARED, sharedRow(row));
    },
    [places],
  );
}

export function useProjectTree(
  projects: readonly SidebarProject[],
  groups: SessionGroupResult[],
  filtered: boolean,
  faces: Faces,
) {
  const filters = useAppliedFilters();
  const sources = useLinkedChats((s) => s.sources);
  const marks = useReadMarks();
  const unread = useUnreadStore((s) => s.unread);
  const connected = useIsConnected();
  const stoppedOf = useStoppedMoves();
  const folded = useSidebarPrefs((s) => s.folded);
  const pinnedProjects = useSidebarPrefs((s) => s.pinnedProjects);
  const hiddenProjects = useSidebarPrefs((s) => s.hiddenProjects);
  const activityInFolded = useSidebarPrefs((s) => s.activityInFolded);
  const active = useAuiState((s) => s.threadListItem?.remoteId);
  const guest = useColumnGuest();
  const shown = useIsSelectionElsewhere(active) ? undefined : active;
  const [held, setHeld] = useState<string>();
  const linked = useMemo(() => linkedByProject(sources), [sources]);
  const placeOf = usePlaceOf(linked);
  const bots = useOwnBots();
  const botOpen = useMemo(() => [...faces.values()].flat().some((bot) => bot.selected), [faces]);
  const { tree, hidden } = useMemo(() => {
    const tree = projectTree({
      projects,
      groups,
      bots,
      // Only a project's name has room for faces under it.
      faces: filters.groupBy !== 'project' ? undefined : filtered ? matchingFaces(faces, filters) : faces,
      linked: filtered ? matchingWorkers(linked, filters) : linked,
      filtered,
      prefs: {
        folded: filtered || filters.groupBy !== 'project' ? allOpen(projects) : folded,
        pinnedProjects,
        hiddenProjects: [],
        activityInFolded,
      },
      isFailed: (item, worker) => unseenFailure(marks, item, worker),
      isUnread: (item) => unseenFailure(marks, item) || isSessionUnread(item, unread),
      isOffline: () => !connected && getActiveDaemon().kind === 'remote',
      isStopped: (item) => stoppedOf(item) !== undefined,
      active: shown,
      held,
      guest: guest?.row,
      placeOf,
    });
    const matches = filtered ? tree.filter((group) => !group.empty) : tree;
    const excluded = new Set(hiddenProjects);
    return { tree: matches.filter((g) => !excluded.has(g.id)), hidden: matches.filter((g) => excluded.has(g.id)) };
  }, [
    projects,
    groups,
    bots,
    faces,
    linked,
    folded,
    pinnedProjects,
    hiddenProjects,
    activityInFolded,
    marks,
    unread,
    connected,
    stoppedOf,
    shown,
    held,
    guest?.row,
    filters,
    filtered,
    placeOf,
  ]);
  useHoldOpenChat(tree, active, botOpen, setHeld);
  return { tree, hidden, placeOf };
}
