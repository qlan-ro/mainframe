/** The sidebar's projects under their own title line, or one project's bots in their place. */
import { filterNames } from './filter/sidebar-filters';
import { useState } from 'react';
import { FolderPlus, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { Hint } from '@/components/ui/hint';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import type { SessionGroupResult } from '@/features/sessions/view-model/group-sessions';
import { useProjectsStore } from '@/store/projects';
import { useSessionFilters } from '@/store/session-filters';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { BotList } from '../projects/BotList';
import { CreateProjectDialog } from '../projects/CreateProjectDialog';
import { ProjectTree } from '../projects/ProjectTree';
import { SidebarScrollRegion } from '../shared/SidebarScrollRegion';
import { useLinkedChats } from './sidebar/linked-chats';
import { isHere, type SidebarProject } from './sidebar/sidebar-projects';
import { SharedProjectRows } from './SharedProjectRows';
import { useSessionsFiltered, type TagChoices } from './view-menu/SessionOptions';
import { ViewMenu } from './view-menu/ViewMenu';

/** The height of a parked project name, which a focused row must scroll clear of. */
const HEAD = 42;

interface SessionsSectionProps {
  projects: readonly SidebarProject[];
  groups: SessionGroupResult[];
  tags: TagChoices;
}

function ProjectsLine({
  projects,
  tags,
  create,
}: Pick<SessionsSectionProps, 'projects' | 'tags'> & { create: () => void }) {
  const filters = useSessionFilters();
  const shown = useSidebarPrefs((s) => projects.filter((p) => !s.hiddenProjects.includes(p.id)).length);
  return (
    <div className="flex h-9 shrink-0 items-center gap-0.5 pt-1.5 pr-3.5 pl-4 text-meta font-semibold text-muted-foreground">
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        {filters.groupBy === 'project' ? 'Projects' : 'By ' + filters.groupBy}
        {shown < projects.length && (
          <span data-testid="sidebar-projects-tally" className="shrink-0 font-normal tabular-nums">
            {shown} of {projects.length}
          </span>
        )}
        <FilterSummary />
      </span>
      {projects.length > 0 && <ViewMenu projects={projects} tags={tags} />}
      {projects.length > 0 && (
        <Hint label="Create project">
          <Button
            size="icon-xs"
            variant="ghost"
            className="text-muted-foreground"
            aria-label="Create project"
            data-testid="project-add"
            data-tut="add-project"
            onClick={create}
          >
            <Plus className="size-3.5" />
          </Button>
        </Hint>
      )}
    </div>
  );
}

function NoMatches() {
  return (
    <div
      data-testid="sidebar-sessions-empty"
      className="flex flex-col items-center gap-1 px-2 py-6 text-center text-meta text-muted-foreground"
    >
      No sessions match these filters.
      <Button variant="link" size="xs" onClick={useSessionFilters((s) => s.clearSessionFilters)}>
        Clear filters
      </Button>
    </div>
  );
}

export function SessionsSection({ projects, groups, tags }: SessionsSectionProps) {
  const listed = useProjectsStore((s) => s.listed);
  const filtered = useSessionsFiltered();
  const [creating, setCreating] = useState(false);
  const [bots, setBots] = useState<string>();
  const create = () => setCreating(true);
  const elsewhere = useLinkedChats((s) => Object.values(s.sources).some(({ rows }) => rows.some((r) => r.session)));
  if (bots && projects.some((p) => p.id === bots && isHere(p)))
    return <BotList id={bots} close={() => setBots(undefined)} />;
  return (
    <>
      <ProjectsLine projects={projects} tags={tags} create={create} />
      {creating && <CreateProjectDialog close={() => setCreating(false)} />}
      <SidebarScrollRegion className="@container/tree" tut="sessions-list" memoryKey="chats" scrollPaddingTop={HEAD}>
        {listed && projects.length === 0 && <FirstProjectRow create={create} />}
        {filtered && !elsewhere && groups.every((group) => group.items.length === 0) && <NoMatches />}
        {(listed || projects.length > 0) && (
          <ProjectTree
            projects={projects}
            groups={groups}
            filtered={filtered}
            colorOf={tags.registry.colorOf}
            showBots={setBots}
          />
        )}
        {listed && !filtered && <SharedProjectRows projects={projects} />}
      </SidebarScrollRegion>
    </>
  );
}

function FirstProjectRow({ create }: { create: () => void }) {
  return (
    <SidebarMenu className="px-2">
      <SidebarMenuItem>
        <SidebarMenuButton className="gap-2.5 pr-1.5 text-body" data-testid="project-create-first" onClick={create}>
          <FolderPlus className="text-ink-secondary" />
          <FadeLabel className="flex-1">Create your first project</FadeLabel>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

function FilterSummary() {
  const filters = useSessionFilters();
  const names = filterNames(filters).join(', ');
  return (
    names && (
      <Button
        variant="link"
        size="xs"
        className="min-w-0 shrink gap-1 px-0 font-normal text-accent-ink"
        aria-label={'Clear filters: ' + names}
        data-testid="sidebar-filter-clear"
        onClick={filters.clearSessionFilters}
      >
        <FadeLabel tooltip={'Clear filters: ' + names}>{names}</FadeLabel>
        <X className="size-3" />
      </Button>
    )
  );
}
