import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
/** The sidebar's projects under their own title line, or one project's bots in their place. */
import { filterNames } from './filter/sidebar-filters';
import { useAppliedFilters, useSessionsFiltered } from './filter/use-applied-filters';
import { useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { FolderPlus, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { Hint } from '@/components/ui/hint';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import type { SessionGroupResult } from '@/features/sessions/view-model/group-sessions';
import { usePreload } from '@/lib/load-on-open';
import { useProjectsStore } from '@/store/projects';
import { useSessionFilters } from '@/store/session-filters';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { BotList } from '../projects/BotList';
import { CreateProjectOnOpen } from '../projects/CreateProjectOnOpen';
import { NewBotOnOpen } from '../projects/NewBotOnOpen';
import { ProjectTree } from '../projects/ProjectTree';
import { SidebarScrollRegion } from '../shared/SidebarScrollRegion';
import { useLinkedChats } from './sidebar/linked-chats';
import { LoadFailure } from './filter/SidebarEmpty';
import { useSessionListLoadState } from './runtime/list-load-state';
import { isHere, type SidebarProject } from './sidebar/sidebar-projects';
import { SharedProjectRows } from './SharedProjectRows';
import type { TagChoices } from './view-menu/SessionOptions';
import { ViewMenu } from './view-menu/ViewMenu';

/** The height of a parked project name, which a focused row must scroll clear of. */
const HEAD = 34;

interface SessionsSectionProps {
  projects: readonly SidebarProject[];
  groups: SessionGroupResult[];
  tags: TagChoices;
  hasSessions?: boolean;
}

function ProjectsLine({
  projects,
  tags,
  create,
  hasSessions,
}: Pick<SessionsSectionProps, 'projects' | 'tags' | 'hasSessions'> & { create: () => void }) {
  const filters = useSessionFilters();
  const archived = useAuiState((s) => !!s.threads.archivedThreadIds?.length);
  const elsewhere = useLinkedChats((s) => Object.values(s.sources).some(({ rows }) => rows.some((r) => r.session)));
  const shown = useSidebarPrefs((s) => projects.filter((p) => !s.hiddenProjects.includes(p.id)).length);
  return (
    <div className="flex h-12 shrink-0 items-center gap-1 pt-4 pr-3 pl-4 text-meta font-medium text-muted-foreground">
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        {filters.groupBy === 'project' ? 'Projects' : 'By ' + filters.groupBy}
        {shown < projects.length && (
          <span data-testid="sidebar-projects-tally" className="shrink-0 font-normal tabular-nums">
            {shown} of {projects.length}
          </span>
        )}
        <FilterSummary />
      </span>
      {(projects.length > 0 || archived || hasSessions || elsewhere) && <ViewMenu projects={projects} tags={tags} />}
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
            <Plus className="size-4" />
          </Button>
        </Hint>
      )}
    </div>
  );
}

export function SessionsSection({
  projects,
  groups,
  tags,
  hasSessions = groups.some((g) => g.items.length > 0),
}: SessionsSectionProps) {
  const listed = useProjectsStore((s) => s.listed);
  const filtered = useSessionsFiltered();
  const [creating, setCreating] = useState(false);
  const [bots, setBots] = useState<{ id: string; anchor: HTMLButtonElement }>();
  const create = () => setCreating(true);
  usePreload(CreateProjectOnOpen);
  usePreload(NewBotOnOpen);
  const failedProjects = useProjectsStore((s) => !s.listed && !s.loading);
  const failedSessions = useSessionListLoadState((s) => s.failed && !s.loaded);
  return (
    <>
      {bots && projects.some((p) => p.id === bots.id && isHere(p)) && (
        <Popover
          open
          onOpenChange={(open) => {
            if (!open) setBots(undefined);
          }}
        >
          <PopoverAnchor virtualRef={{ current: bots.anchor }} />
          <PopoverContent
            side="right"
            align="start"
            aria-label="Project bots"
            className="p-1"
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              bots.anchor.focus();
            }}
          >
            <BotList id={bots.id} close={() => setBots(undefined)} />
          </PopoverContent>
        </Popover>
      )}
      <ProjectsLine projects={projects} tags={tags} create={create} hasSessions={hasSessions} />
      {creating && <CreateProjectOnOpen close={() => setCreating(false)} />}
      <SidebarScrollRegion className="@container/tree" tut="sessions-list" memoryKey="chats" scrollPaddingTop={HEAD}>
        {listed && projects.length === 0 && <FirstProjectRow create={create} />}
        {(failedProjects || failedSessions) && <LoadFailure projects={failedProjects} />}
        {(listed || projects.length > 0) && (!failedSessions || groups.length > 0 || projects.length > 0) && (
          <ProjectTree
            projects={projects}
            groups={groups}
            filtered={filtered}
            colorOf={tags.registry.colorOf}
            showBots={(id, anchor) => setBots({ id, anchor })}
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
        <SidebarMenuButton
          size="sm"
          className="gap-2.25 pr-2 pl-2.25 text-body"
          data-testid="project-create-first"
          onClick={create}
        >
          <FolderPlus className="text-ink-secondary" />
          <FadeLabel className="flex-1">Create your first project</FadeLabel>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

function FilterSummary() {
  const filters = useAppliedFilters();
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
