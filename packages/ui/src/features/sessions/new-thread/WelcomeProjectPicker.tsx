import { lazy, Suspense, useState } from 'react';
import { MenuSearchField, MenuSearchInput } from '@/components/ui/menu-search';
import { useProjectColors, projectMark } from '../sidebar/project-color';
import { ChevronDown, FolderOpen, Plus } from 'lucide-react';
import { useThreadItems } from '@/features/sessions/runtime/use-thread-items';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { listedThreadItemsToSessionItems } from '@/features/sessions/view-model/task-chats';
import { sortProjectsByRecentActivity } from '@/features/sessions/view-model/project-activity';
import { useShownProjects } from '../sidebar/use-shown-projects';
import { useProjects } from '../use-projects';

const CreateProject = lazy(async () => ({
  default: (await import('@/features/projects/CreateProjectDialog')).CreateProjectDialog,
}));

export interface WelcomeProjectPickerProps {
  /** undefined = not yet resolved, null = "No project", a string = a project id. */
  projectId: string | null | undefined;
  onSelect: (projectId: string | null) => void;
  /** Controlled, so ⌘; can open it. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}

function ProjectTrigger({
  projectId,
  projectName,
  className,
}: Pick<WelcomeProjectPickerProps, 'projectId' | 'className'> & { projectName?: string | null }) {
  const label = projectId === null ? 'No project' : (projectName ?? 'Choose a project');

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            data-testid="welcome-project"
            aria-label={`Project: ${projectId === null ? 'No project' : (projectName ?? 'not chosen')}`}
            className={cn(
              'inline-flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 transition-colors hover:bg-muted focus-visible:focus-line',
              className,
            )}
          >
            <FolderOpen size={14} className="shrink-0" aria-hidden />
            <span className="truncate" title={label}>
              {label}
            </span>
            <ChevronDown size={12} className="shrink-0 text-muted-foreground" aria-hidden />
          </button>
        </DropdownMenuTrigger>
      </TooltipTrigger>
      <TooltipContent>Select project ⌘;</TooltipContent>
    </Tooltip>
  );
}

function ProjectSearch({
  query,
  setQuery,
  found,
}: {
  query: string;
  setQuery: (value: string) => void;
  found: boolean;
}) {
  return (
    <MenuSearchField>
      <MenuSearchInput
        autoFocus
        data-testid="welcome-project-search"
        aria-label="Search projects"
        placeholder="Search projects…"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' || event.key === 'Tab') return;
          event.stopPropagation();
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'ArrowDown' || event.key === 'Enter') {
            event.preventDefault();
            const first = event.currentTarget
              .closest('[role=menu]')
              ?.querySelector<HTMLElement>('[role=menuitemradio]');
            if (event.key === 'ArrowDown') first?.focus();
            else if (query.trim() && found) first?.click();
          }
        }}
      />
    </MenuSearchField>
  );
}

function ProjectOptions({
  matches,
  projectId,
  onSelect,
}: Pick<WelcomeProjectPickerProps, 'projectId' | 'onSelect'> & {
  matches: ReturnType<typeof useProjects>['projects'];
}) {
  const projectColor = useProjectColors();
  return (
    <DropdownMenuRadioGroup
      value={projectId === null ? 'none' : (projectId ?? '')}
      onValueChange={(id) => onSelect(id === 'none' ? null : id)}
    >
      {matches.map((project) => (
        <DropdownMenuRadioItem
          key={project.id}
          value={project.id}
          data-testid={`welcome-project-${project.id}`}
          aria-label={project.name}
        >
          <span
            aria-hidden
            className="grid size-5 shrink-0 place-items-center rounded text-xs"
            style={projectMark(projectColor(project.id))}
          >
            {project.name.trim().charAt(0).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1 truncate" title={project.name}>
            {project.name}
          </span>
        </DropdownMenuRadioItem>
      ))}
      <DropdownMenuSeparator />
      <DropdownMenuRadioItem value="none" data-testid="welcome-project-picker-no-project">
        No project
      </DropdownMenuRadioItem>
    </DropdownMenuRadioGroup>
  );
}

export function WelcomeProjectPicker({
  projectId,
  onSelect,
  open,
  onOpenChange,
  className,
}: WelcomeProjectPickerProps) {
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);

  const projects = useShownProjects(useProjects().projects);
  const threadItems = useThreadItems();
  const sortedProjects = sortProjectsByRecentActivity(projects, listedThreadItemsToSessionItems(threadItems));
  const matches = sortedProjects.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()));
  const projectName = projectId == null ? null : (projects.find((p) => p.id === projectId)?.name ?? projectId);
  return (
    <>
      <DropdownMenu
        open={open}
        onOpenChange={(value) => {
          setQuery('');
          onOpenChange?.(value);
        }}
      >
        <ProjectTrigger projectId={projectId} projectName={projectName} className={className} />
        <DropdownMenuContent
          data-testid="welcome-project-picker"
          align="start"
          sideOffset={6}
          className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-60 overflow-y-auto"
        >
          <ProjectSearch query={query} setQuery={setQuery} found={matches.length > 0} />
          <ProjectOptions matches={matches} projectId={projectId} onSelect={onSelect} />
          <DropdownMenuSeparator />
          <DropdownMenuItem data-testid="welcome-project-create" onSelect={() => setCreating(true)}>
            <Plus />
            Create project…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {creating && (
        <Suspense>
          <CreateProject close={() => setCreating(false)} />
        </Suspense>
      )}
    </>
  );
}
