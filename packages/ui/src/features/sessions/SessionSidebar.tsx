/**
 * The sidebar's Chats view: the fixed rows and the projects, fed by the daemon's
 * thread list. `layout/AppSidebar` owns the `Sidebar` shell and the footer.
 *
 * It subscribes to the stable `threads.threadItems` array, projects it once, then
 * filters and orders it with the pure view-models.
 */
import { useMemo } from 'react';
import { SYNTHETIC_TAGS } from '@qlan-ro/mainframe-types';
import { Hint } from '@/components/ui/hint';
import { SidebarHeader, SidebarTrigger } from '@/components/ui/sidebar';
import { useStableList } from '@/lib/use-stable-list';
import { useToday } from '@/lib/use-today';
import { useSessionFilters } from '@/store/session-filters';
import { ProjectSources } from '../projects/ProjectSources';
import { applySessionFilters } from './filter/apply-session-filters';
import { hasSynthetic, tagsInUse } from './filter/tags-in-use';
import { useDaemonPort } from './runtime/daemon-port-context';
import { useLoadEverySession } from './runtime/use-load-every-session';
import { useThreadItems } from './runtime/use-thread-items';
import { SessionLineageProvider, useSessionLineageValue } from './SessionLineageContext';
import { SessionsSection } from './SessionsSection';
import { useDraftRow } from './sidebar/use-draft-row';
import { SidebarNav } from './SidebarNav';
import { useTagRegistry } from './tags/use-tag-registry';
import { useProjects } from './use-projects';
import type { SessionItem } from './view-model/chat-to-thread-custom';
import type { TagChoices } from './view-menu/SessionOptions';
import { arrangeSessions } from './view-model/group-sessions';
import { ShareSources } from './sidebar/ShareSources';
import { useSidebarProjects } from './sidebar/use-sidebar-projects';
import { WorkerSources } from './sidebar/WorkerSources';
import { listedThreadItemsToSessionItems } from './view-model/task-chats';

/** Projects are chosen in the project tree, so no session is filtered by project here. */
const EVERY_PROJECT: ReadonlySet<string> = new Set();

function useTagChoices(items: SessionItem[]): TagChoices {
  const registry = useTagRegistry(useDaemonPort());
  const names = useMemo(() => tagsInUse(items, EVERY_PROJECT), [items]);
  const synthetic = useMemo(() => SYNTHETIC_TAGS.filter((kind) => hasSynthetic(items, kind)), [items]);
  return { names, synthetic, registry };
}

export function SessionSidebar() {
  const threadItems = useThreadItems();
  useLoadEverySession();

  // Project outside the selector — a fresh array inside it would loop useAuiState's Object.is.
  // Task chats have no row: each lives in its parent's `delegate_task` card.
  // A reload hands back the same SessionItems for unchanged chats, so the list
  // keeps its identity — and every memo below — when nothing visible moved.
  const allItems = useStableList(
    useMemo<SessionItem[]>(() => listedThreadItemsToSessionItems(threadItems), [threadItems]),
  );
  const { statusFilter, selectedTags, selectedSynthetic, sortMode } = useSessionFilters();
  const { projects } = useProjects();
  const items = useMemo(
    () =>
      applySessionFilters(allItems, { filterProjectIds: EVERY_PROJECT, statusFilter, selectedTags, selectedSynthetic }),
    [allItems, statusFilter, selectedTags, selectedSynthetic],
  );
  const sortedProjects = useSidebarProjects(projects, allItems);

  // Today's date, so the groups move on at midnight even when no session does.
  const today = useToday();
  const groups = useMemo(
    () => arrangeSessions(items, sortMode, today, sortedProjects),
    [items, sortMode, today, sortedProjects],
  );

  // Fork lineage (todo #343): shared with every row via context rather than
  // per-row prop drilling. `unfilteredIds` distinguishes a parent hidden by a
  // filter from one absent from the loaded set entirely (archived/deleted).
  const lineage = useSessionLineageValue(allItems, groups);
  const draft = useDraftRow(allItems);
  const tags = useTagChoices(allItems);

  return (
    <>
      <ProjectSources projects={projects} />
      <WorkerSources projects={sortedProjects} />
      <ShareSources projects={sortedProjects} />
      <SidebarHeader className="gap-0 pt-0 pb-0">
        <div className="flex justify-end">
          <Hint label="Hide sidebar">
            <SidebarTrigger className="size-8 rounded-md" data-testid="sidebar-collapse" />
          </Hint>
        </div>
        <SidebarNav />
      </SidebarHeader>
      <SessionLineageProvider value={lineage}>
        <SessionsSection projects={sortedProjects} groups={groups} draft={draft} tags={tags} />
      </SessionLineageProvider>
    </>
  );
}
