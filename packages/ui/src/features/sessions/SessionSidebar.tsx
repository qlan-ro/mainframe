import { unseenFailure, useReadMarks } from './read-marks';
/**
 * The sidebar's Chats view: the fixed rows and the projects, fed by the daemon's
 * thread list. `layout/AppSidebar` owns the `Sidebar` shell and the footer.
 *
 * It subscribes to the stable `threads.threadItems` array, projects it once, then
 * filters and orders it with the pure view-models.
 */
import { useCallback, useMemo } from 'react';
import { SYNTHETIC_TAGS } from '@qlan-ro/mainframe-types';
import { SidebarHeader } from '@/components/ui/sidebar';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useStableList } from '@/lib/use-stable-list';
import { placeIn, useSessionPlaces } from '@/store/session-places';
import { useActiveWorkerId } from '../projects/placement/worker-client';
import { NoProjectBots } from '../projects/NoProjectBots';
import { ProjectSources } from '../projects/ProjectSources';
import { useSidebarBots } from '../projects/use-sidebar-bots';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { useUnreadStore } from '@/store/unread-store';
import { stateOf } from '../projects/project-tree';
import { matching, statusCounts } from './filter/sidebar-filters';
import { useAppliedFilters } from './filter/use-applied-filters';
import { useLinkedChats } from './sidebar/linked-chats';
import { isSessionUnread } from './view-model/session-unread';
import { hasSynthetic, tagsInUse } from './filter/tags-in-use';
import { useDaemonPort } from './runtime/daemon-port-context';
import { useLoadEverySession } from './runtime/use-load-every-session';
import { useThreadItems } from './runtime/use-thread-items';
import { SessionLineageProvider, useSessionLineageValue } from './SessionLineageContext';
import { SessionsSection } from './SessionsSection';
import { useDraftRow } from './sidebar/use-draft-row';
import { SidebarNav } from './SidebarNav';
import { useIsDeleted } from '../undo-delete/pending';
import { useTagRegistry } from './tags/use-tag-registry';
import { useProjects } from './use-projects';
import type { SessionItem } from './view-model/chat-to-thread-custom';
import type { TagChoices } from './view-menu/SessionOptions';
import { arrangeSessions } from './view-model/group-sessions';
import { ShareSources } from './sidebar/ShareSources';
import { useSidebarProjects } from './sidebar/use-sidebar-projects';
import { WatchUnsentChats } from './sidebar/unsent-chats';
import { WorkerSources } from './sidebar/WorkerSources';
import { useListedSessions } from '../projects/consults/consult-chats';

/** Projects are chosen in the project tree, so no session is filtered by project here. */
const EVERY_PROJECT: ReadonlySet<string> = new Set();

interface OnWorker {
  workerId: string;
  item: SessionItem;
}

function useTagChoices(own: SessionItem[], elsewhere: OnWorker[]): TagChoices {
  const registry = useTagRegistry(useDaemonPort());
  const deleted = useIsDeleted('tag');
  const { workerId: active } = registry;
  const names = useMemo(() => {
    const left = ({ workerId, item }: OnWorker) => ({
      ...item,
      custom: { ...item.custom, tags: item.custom.tags.filter((name) => !deleted(workerId, name)) },
    });
    return tagsInUse([...own.map((item) => ({ workerId: active, item })), ...elsewhere].map(left), EVERY_PROJECT);
  }, [own, elsewhere, deleted, active]);
  const synthetic = useMemo(() => {
    const items = [...own, ...elsewhere.map(({ item }) => item)];
    return SYNTHETIC_TAGS.filter((kind) => hasSynthetic(items, kind));
  }, [own, elsewhere]);
  return { names, synthetic, registry };
}

export function SessionSidebar() {
  const threadItems = useThreadItems();
  useLoadEverySession();

  // Project outside the selector — a fresh array inside it would loop useAuiState's Object.is.
  // Task chats have no row: each lives in its parent's `delegate_task` card, as a bot's answer lives where it was asked.
  // A reload hands back the same SessionItems for unchanged chats, so the list
  // keeps its identity — and every memo below — when nothing visible moved.
  const allItems = useStableList(useListedSessions(threadItems));
  const filters = useAppliedFilters();
  const active = useActiveWorkerId();
  const { projects } = useProjects();
  const unread = useUnreadStore((s) => s.unread);
  const marks = useReadMarks();
  const state = (item: SessionItem) => stateOf(item, unseenFailure(marks, item) || isSessionUnread(item, unread));
  const sources = useLinkedChats((s) => s.sources);
  const workers = Object.values(sources).flatMap((source) => source.rows.filter((r) => r.session));
  const counts = statusCounts([...allItems.map(state), ...workers.map((r) => r.state)]);
  const items = useStableList(
    matching(
      allItems,
      filters,
      (item) => item,
      state,
      () => active,
    ),
  );
  const sortedProjects = useSidebarProjects(projects, allItems);
  const bots = useSidebarBots(sortedProjects);
  const places = useSessionPlaces((s) => s.places);
  const placeOf = useCallback((item: SessionItem) => placeIn(places, getActiveDaemon().id, item), [places]);

  const groups = useMemo(
    () => arrangeSessions(items, 'project', undefined, sortedProjects, placeOf),
    [items, sortedProjects, placeOf],
  );

  // Fork lineage (todo #343): shared with every row via context rather than
  // per-row prop drilling. `unfilteredIds` distinguishes a parent hidden by a
  // filter from one absent from the loaded set entirely (archived/deleted).
  const lineage = useSessionLineageValue(allItems, groups);
  const draft = useDraftRow(allItems);
  const tags = useTagChoices(
    allItems,
    workers.map((r) => r.session!),
  );

  return (
    <>
      <ProjectSources projects={projects} />
      <WorkerSources projects={sortedProjects} />
      <ShareSources projects={sortedProjects} />
      <WatchUnsentChats />
      <SidebarHeader className="gap-0 pt-0 pb-0">
        <SidebarNav draft={draft} projectName={sortedProjects.find((p) => p.id === draft.model?.projectId)?.name} />
      </SidebarHeader>
      <NoProjectBots bots={bots.get(NO_PROJECT) ?? []} />
      <SessionLineageProvider value={lineage}>
        <SessionsSection
          projects={sortedProjects}
          groups={groups}
          bots={bots}
          hasSessions={allItems.length > 0}
          tags={{ ...tags, counts }}
        />
      </SessionLineageProvider>
    </>
  );
}
