/** The sidebar's projects under their own title line, or one project's bots in their place. */
import { useState } from 'react';
import { FolderPlus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { Hint } from '@/components/ui/hint';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import type { SessionGroupResult } from '@/features/sessions/view-model/group-sessions';
import type { DraftRowState } from '@/features/sessions/sidebar/use-draft-row';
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
import { DraftSessionRow } from './DraftSessionRow';
import { useSessionsFiltered, type TagChoices } from './view-menu/SessionOptions';
import { ViewMenu } from './view-menu/ViewMenu';

/** The height of a parked project name, which a focused row must scroll clear of. */
const HEAD = 42;

interface SessionsSectionProps {
  projects: readonly SidebarProject[];
  groups: SessionGroupResult[];
  draft: DraftRowState;
  tags: TagChoices;
}

function ProjectsLine({
  projects,
  tags,
  create,
}: Pick<SessionsSectionProps, 'projects' | 'tags'> & { create: () => void }) {
  const shown = useSidebarPrefs((s) => projects.filter((p) => !s.hiddenProjects.includes(p.id)).length);
  return (
    <div className="flex h-9 shrink-0 items-center gap-0.5 pt-1.5 pr-3.5 pl-4 text-meta font-medium text-muted-foreground">
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        Projects
        {shown < projects.length && (
          <span data-testid="sidebar-projects-tally" className="font-normal tabular-nums">
            {shown} of {projects.length}
          </span>
        )}
      </span>
      <ViewMenu projects={projects} tags={tags} />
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
    </div>
  );
}

function DraftRow({ draft, projects }: Pick<SessionsSectionProps, 'draft' | 'projects'>) {
  if (draft.model == null) return null;
  const { projectId } = draft.model;
  const name = projectId == null ? 'No project' : (projects.find((p) => p.id === projectId)?.name ?? projectId);
  return (
    <SidebarMenu className="px-2 pb-1">
      <DraftSessionRow
        projectId={projectId}
        projectName={name}
        selected={draft.selected}
        onSelect={draft.onSelect}
        onDiscard={draft.onDiscard}
      />
    </SidebarMenu>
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

export function SessionsSection({ projects, groups, draft, tags }: SessionsSectionProps) {
  const listed = useProjectsStore((s) => s.listed);
  const sort = useSessionFilters((s) => s.sortMode);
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
        <DraftRow draft={draft} projects={projects} />
        {filtered && !elsewhere && groups.every((group) => group.items.length === 0) && <NoMatches />}
        {(listed || projects.length > 0) && (
          <ProjectTree
            projects={projects}
            groups={groups}
            sort={sort}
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
