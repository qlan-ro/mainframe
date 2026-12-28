/** A project's name in the sidebar: opens its Home. Its tools show on hover, over the name's right end. */
import type { ReactNode } from 'react';
import { ProjectMenu } from './ProjectMenu';
import { Ellipsis, Bot, ChevronDown, ChevronRight, Cloud, CloudOff, Inbox, Loader2, Pin, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { Hint } from '@/components/ui/hint';
import { SidebarGroupLabel } from '@/components/ui/sidebar';
import { StateIcon } from '../shared/StateWord';
import { cn } from '@/lib/utils';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useSharedWork } from '../cloud/workspace';
import { ProjectAvatar } from '../sessions/ProjectAvatar';
import { projectColor } from '../sessions/sidebar/project-color';
import { isHere, type SidebarProject } from '../sessions/sidebar/sidebar-projects';
import type { ChatRow, ProjectGroup, ProjectSummary } from './project-tree';

export interface ProjectHeaderActions {
  openHome: (group: ProjectGroup) => void;
  showBots: (id: string, anchor: HTMLButtonElement) => void;
  startSession: (group: ProjectGroup) => void;
  openChat: (row: ChatRow) => void;
  remove: (project: SidebarProject, row?: HTMLElement) => void;
}

type Props = { group: ProjectGroup; foldable: boolean } & ProjectHeaderActions;

function Tool({
  label,
  testId,
  onClick,
  children,
  ...props
}: {
  label: string;
  testId: string;
  onClick: React.MouseEventHandler<HTMLButtonElement>;
  children: ReactNode;
  'aria-pressed'?: boolean;
  'aria-expanded'?: boolean;
}) {
  return (
    <Hint label={label}>
      <Button
        variant="ghost"
        size="icon-xs"
        className="text-muted-foreground aria-expanded:bg-transparent aria-expanded:hover:bg-sidebar-accent"
        aria-label={label}
        data-testid={testId}
        onClick={onClick}
        {...props}
      >
        {children}
      </Button>
    </Hint>
  );
}

function summaryText({ state, count }: ProjectSummary): string {
  if (state === 'needs-you') return count > 1 ? `${count} waiting` : 'Needs you';
  return `${count} ${state}`;
}

/** The most urgent thing in a project whose chats aren't listed. Opens the first of them. */
function Summary({ group, name, openChat }: Pick<Props, 'group' | 'openChat'> & { name: string }) {
  const { summary } = group;
  if (!summary) return null;
  const text = summaryText(summary);
  const label = `${text} in ${name}. Open ${summary.first.title}`;
  return (
    <Hint label={label}>
      <Button
        variant="ghost"
        size="xs"
        className="min-w-6 px-1 font-normal text-warning hover:text-warning"
        aria-label={label}
        data-testid={`project-status-${group.id}`}
        data-state-of={summary.state}
        onClick={() => openChat(summary.first)}
      >
        {summary.state === 'needs-you' && (
          <>
            <StateIcon state="needs-you" />
            {summary.count > 1 && <span className="tabular-nums">{summary.count}</span>}
          </>
        )}
        {summary.state === 'running' && (
          <Loader2 className="size-4! animate-spin text-live motion-reduce:animate-none" />
        )}
        {summary.state === 'unread' && <span className="size-2 rounded-full bg-accent-fill" />}
      </Button>
    </Hint>
  );
}

/** Only on workers that can't be reached now. The active worker says so for itself. */
const isOffline = ({ project }: ProjectGroup) =>
  !!project?.places && !isHere(project) && project.places.every((place) => !place.online);

function Mark({ group }: { group: ProjectGroup }) {
  if (!group.project) return <Inbox aria-hidden className="size-4.5 shrink-0 text-muted-foreground" />;
  return (
    <span aria-hidden className="flex">
      <ProjectAvatar name={group.project.name} color={projectColor(group.id)} size={18} />
    </span>
  );
}

function HomeButton({ group, name, openHome }: Pick<Props, 'group' | 'openHome'> & { name: string }) {
  const work = useSharedWork(group.id);
  const cloud = group.project?.cloud;
  const shared = !!work?.project || (!!cloud && !!work?.snapshot?.projects.some((p) => p.id === cloud));
  const offline = isOffline(group);
  return (
    <button
      type="button"
      data-testid={`project-home-${group.id}`}
      data-active={group.open || undefined}
      aria-label={group.project ? name : 'No project. Open Home'}
      className={cn(
        'flex min-h-7.5 min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1 text-left text-body font-medium text-sidebar-foreground outline-hidden focus-visible:focus-line-inset',
        'hover:bg-sidebar-accent data-active:bg-chrome-selected',
        group.project
          ? 'group-hover/head:pr-20 group-has-focus-visible/head:pr-20'
          : 'group-hover/head:pr-14 group-has-focus-visible/head:pr-14',
      )}
      onClick={() => openHome(group)}
    >
      <Mark group={group} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-1.5">
          <FadeLabel className={cn(offline && 'text-muted-foreground')}>{name}</FadeLabel>
          {shared && <Cloud aria-label="Shared project" className="size-3.5 shrink-0 text-muted-foreground" />}
          {offline && <CloudOff aria-label="Offline" className="size-3.5 shrink-0 text-muted-foreground" />}
        </span>
      </span>
    </button>
  );
}

export function ProjectHeader({ group, foldable, openHome, showBots, startSession, openChat, remove }: Props) {
  const setFolded = useSidebarPrefs((s) => s.setFolded);
  const name = group.project?.name ?? 'No project';
  const here = !group.project || isHere(group.project);
  return (
    <ProjectMenu group={group} remove={remove}>
      <SidebarGroupLabel
        data-project-head=""
        className="group/head group-data-[state=open]/trigger:bg-sidebar-accent h-auto min-h-8.5 rounded-none bg-sidebar px-2 pr-1.5 @max-[250px]/tree:pl-1.5"
      >
        <div className="relative flex min-w-0 flex-1 items-center">
          <HomeButton group={group} name={name} openHome={openHome} />
          <div className="pointer-events-none absolute inset-y-0 right-1 flex items-center opacity-0 group-hover/head:pointer-events-auto group-hover/head:opacity-100 group-has-focus-visible/head:pointer-events-auto group-has-focus-visible/head:opacity-100">
            {here && group.project && (
              <Tool
                label={`${name} bots`}
                testId={`project-bots-${group.id}`}
                onClick={(e) => showBots(group.id, e.currentTarget)}
              >
                <Bot />
              </Tool>
            )}
            {!isOffline(group) && (
              <Tool
                label={group.project ? `New session in ${name}` : 'New session without a project'}
                testId={`project-session-${group.id}`}
                onClick={() => startSession(group)}
              >
                <Plus />
              </Tool>
            )}
            <Button
              variant="ghost"
              size="icon-xs"
              data-testid={`project-more-${group.id}`}
              aria-haspopup="menu"
              aria-label={`More for ${name}`}
              onClick={(e) => {
                const button = e.currentTarget;
                const rect = button.getBoundingClientRect();
                button.closest('[data-project-trigger]')?.dispatchEvent(
                  new MouseEvent('contextmenu', {
                    bubbles: true,
                    cancelable: true,
                    clientX: rect.left,
                    clientY: rect.bottom,
                  }),
                );
              }}
            >
              <Ellipsis />
            </Button>
          </div>
        </div>
        {group.pinned && (
          <Pin
            aria-label="Pinned"
            className="size-3 fill-current group-hover/head:invisible group-has-focus-visible/head:invisible"
          />
        )}
        <Summary group={group} name={name} openChat={openChat} />
        {foldable && (
          <Tool
            label={`${group.folded ? 'Expand' : 'Collapse'} ${name}`}
            testId={`project-fold-${group.id}`}
            aria-expanded={!group.folded}
            onClick={() => setFolded(group.id, !group.folded)}
          >
            {group.folded ? <ChevronRight /> : <ChevronDown />}
          </Tool>
        )}
      </SidebarGroupLabel>
    </ProjectMenu>
  );
}
