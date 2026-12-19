import { useSharedWork } from '../cloud/workspace';
import { Bot, Cloud, ChevronDown, ChevronRight, ListFilter, Plus, Sparkles, Users } from 'lucide-react';
import type { Project } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { useStartProjectSession } from '../sessions/new-thread/use-start-new-session';
import { useBotDirectory, useOpenBot } from './bot-directory';
import type { ProjectView, ProjectFilter } from './project-tree';
import { SharedBotRows, SharedBotSessions } from '../shared-bots';
import { RemoteBotRows } from './placement/RemoteBotRows';

interface Props {
  project: Project;
  view?: ProjectView;
  update: (patch: ProjectView) => void;
  create: () => void;
  active?: string;
  empty: boolean;
}

const filters = [
  ['all', 'All sessions'],
  ['running', 'Running'],
  ['needs-you', 'Needs you'],
  ['status', 'Group by status'],
] as const;
const row = 'h-7 min-w-0 justify-start gap-2 px-2 text-body font-normal';
function SessionActions({ project, view, update }: Props) {
  const openDraft = useStartProjectSession();
  const filter = view?.filter ?? 'all';
  return (
    <div className="flex items-center pl-2 text-meta text-ink-secondary">
      <span className="flex-1">Sessions</span>
      {filter !== 'all' && (
        <span className="truncate">{filter === 'status' ? 'Status' : filters.find(([v]) => v === filter)?.[1]}</span>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            data-testid={`project-filter-${project.id}`}
            aria-label={`Filter sessions in ${project.name}`}
          >
            <ListFilter />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuRadioGroup value={filter} onValueChange={(v) => update({ filter: v as ProjectFilter })}>
            {filters.map(([v, label]) => (
              <DropdownMenuRadioItem key={v} data-testid={`project-filter-${project.id}-${v}`} value={v}>
                {label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        variant="ghost"
        size="icon-xs"
        data-testid={`project-session-${project.id}`}
        aria-label={`Start a session in ${project.name}`}
        onClick={() => openDraft(project.id)}
      >
        <Plus />
      </Button>
    </div>
  );
}

function ProjectBots({ project, active, create }: Props) {
  const { data, error, reload } = useBotDirectory(project.id);
  const open = useOpenBot();
  return (
    <>
      <div className="flex items-center pl-2 text-meta text-ink-secondary">
        <span className="flex-1">Bots</span>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`New bot in ${project.name}`}
          data-testid={`project-new-bot-${project.id}`}
          onClick={create}
        >
          <Plus />
        </Button>
      </div>
      {error && (
        <Button variant="link" size="xs" data-testid={`bots-retry-${project.id}`} onClick={reload}>
          Couldn’t load bots. Retry
        </Button>
      )}
      {!data && !error && (
        <div role="status" className="px-2 py-1 text-meta text-muted-foreground">
          Loading bots…
        </div>
      )}
      {data?.bots.map((bot) => (
        <Button
          variant="ghost"
          size="sm"
          key={bot.id}
          data-testid={`project-bot-${project.id}-${bot.id}`}
          className={cn(row, 'w-full', bot.chatId === active && 'bg-chrome-selected')}
          onClick={() => void open(project.id, bot)}
        >
          {bot.coordinator ? <Sparkles className="size-3.5" /> : <Bot className="size-3.5" />}
          <FadeLabel className="flex-1 text-left">{bot.coordinator ? 'Coordinator' : bot.name}</FadeLabel>
          {bot.shared && <Users aria-label="Shared" className="size-3.5" />}
        </Button>
      ))}
      <SharedBotRows localId={project.id} />
      <RemoteBotRows projectId={project.id} className={cn(row, 'w-full')} open={(bot) => void open(project.id, bot)} />
    </>
  );
}

function ProjectAudience({ id }: { id: string }) {
  const work = useSharedWork(id);
  return work?.project ? <Cloud aria-label="Shared project" className="size-3.5 text-ink-secondary" /> : null;
}

function emptySessions(filter?: ProjectFilter) {
  if (filter === 'running') return 'No sessions running';
  if (filter === 'needs-you') return 'No sessions need you';
  return 'No private sessions here';
}

export function ProjectHeader(props: Props) {
  const { project, view, update, empty } = props;
  const open = useOpenBot();
  const collapsed = !!view?.collapsed;
  return (
    <div className="pt-1">
      <div className="flex items-center">
        <Button
          variant="ghost"
          size="sm"
          className={cn(row, 'flex-1 font-medium')}
          data-testid={`project-home-${project.id}`}
          onClick={() => {
            update({ collapsed: false });
            void open(project.id);
          }}
        >
          <span className="flex size-4 shrink-0 items-center justify-center rounded bg-muted text-meta">
            {Array.from(project.name)[0]?.toUpperCase()}
          </span>
          <FadeLabel className="flex-1 text-left">{project.name}</FadeLabel>
          <ProjectAudience id={project.id} />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          data-testid={`project-fold-${project.id}`}
          aria-expanded={!collapsed}
          aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${project.name}`}
          onClick={() => update({ collapsed: !collapsed })}
        >
          {collapsed ? <ChevronRight /> : <ChevronDown />}
        </Button>
      </div>
      {!collapsed && (
        <div className="ml-3 border-l border-sidebar-border pl-1">
          <ProjectBots {...props} />
          <SessionActions {...props} />
          <SharedBotSessions localId={project.id} />
          {empty && <p className="px-2 py-1 text-meta text-muted-foreground">{emptySessions(view?.filter)}</p>}
        </div>
      )}
    </div>
  );
}
