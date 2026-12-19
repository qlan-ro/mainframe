import { useMemo, useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { Virtuoso } from 'react-virtuoso';
import type { Project, TagColor } from '@qlan-ro/mainframe-types';
import { ListFilter, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { SidebarMenu } from '@/components/ui/sidebar';
import { useSessionFilters } from '@/store/session-filters';
import { useScrollRegion } from '../shared/SidebarScrollRegion';
import { SidebarScopeStrip } from '../sessions/SidebarScopeStrip';
import { SessionRow } from '../sessions/SessionRow';
import type { SessionGroupResult } from '../sessions/view-model/group-sessions';
import { useNudgeViewport } from '../sessions/use-nudge-viewport';
import { useDirectoryEntries } from './bot-directory';
import { ProjectHeader } from './ProjectHeader';
import { projectTree, type ProjectView } from './project-tree';
import { NewBotDialog } from './NewBotDialog';

/** The Projects header's filter and add, always shown; every add opens the host's CreateProjectDialog. */
export function ProjectActions({ create }: { create: () => void }) {
  const [filtering, setFiltering] = useState(false);
  const count = useSessionFilters((s) => s.filterProjectIds.size);
  return (
    <>
      <Popover open={filtering} onOpenChange={setFiltering}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            className={count ? 'text-accent-ink' : undefined}
            variant="ghost"
            size="icon-xs"
            aria-label="Filter projects"
            data-testid="project-filter"
          >
            <ListFilter />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="p-2">
          <SidebarScopeStrip
            onAddProject={() => {
              setFiltering(false);
              create();
            }}
          />
        </PopoverContent>
      </Popover>
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        aria-label="Add project"
        data-testid="project-add"
        data-tut="add-project"
        onClick={create}
      >
        <Plus />
      </Button>
    </>
  );
}

interface TreeProps {
  projects: readonly Project[];
  groups: SessionGroupResult[];
  colorOf: (name: string) => TagColor;
}

function useTreeRows({ projects, groups }: TreeProps) {
  const entries = useDirectoryEntries();
  const scope = useSessionFilters((s) => s.filterProjectIds);
  const [views, setViews] = useState(new Map<string, ProjectView>());
  const rows = useMemo(() => {
    const direct = new Set<string>();
    for (const entry of entries.values())
      for (const bot of entry.data?.bots ?? []) if (bot.chatId) direct.add(bot.chatId);
    return projectTree(projects, groups, scope, views, direct);
  }, [entries, groups, projects, scope, views]);
  function update(id: string, patch: ProjectView) {
    setViews((prev) => new Map(prev).set(id, { ...prev.get(id), ...patch }));
  }
  return { rows, views, update };
}

export function ProjectTree(props: TreeProps) {
  const parent = useScrollRegion();
  useNudgeViewport(parent);
  const { rows, views, update } = useTreeRows(props);
  const active = useAuiState((s) => s.threadListItem?.remoteId);
  const [creating, setCreating] = useState<string>();
  if (!parent) return null;
  return (
    <>
      {creating && <NewBotDialog id={creating} close={() => setCreating(undefined)} />}
      <Virtuoso
        data={rows}
        computeItemKey={(_, r) => r.key}
        customScrollParent={parent}
        increaseViewportBy={200}
        defaultItemHeight={28}
        itemContent={(_, r) => {
          if (r.kind === 'heading') return <div className="py-1 pl-7 text-meta text-ink-secondary">{r.label}</div>;
          if (r.kind === 'project')
            return (
              <ProjectHeader
                project={r.project}
                empty={r.empty}
                view={views.get(r.project.id)}
                active={active}
                create={() => setCreating(r.project.id)}
                update={(patch) => update(r.project.id, patch)}
              />
            );
          return (
            <SidebarMenu className={r.project ? 'ml-3 w-auto border-l border-sidebar-border pl-1' : undefined}>
              <SessionRow item={r.item} depth={r.depth} colorOf={props.colorOf} projectName={r.project?.name} />
            </SidebarMenu>
          );
        }}
      />
    </>
  );
}
