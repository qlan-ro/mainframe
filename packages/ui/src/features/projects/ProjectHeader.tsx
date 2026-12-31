/** A project's name in the sidebar: opens its Home. Its tools show on hover, at the right end. */
import type { ReactNode } from 'react';
import { ProjectMenu } from './ProjectMenu';
import { RoleLabel } from './RoleLabel';
import { Ellipsis, Bot, ChevronDown, ChevronRight, Cloud, CloudOff, Inbox, Pin, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { Hint } from '@/components/ui/hint';
import { SidebarGroupLabel } from '@/components/ui/sidebar';
import { Spinner } from '@/components/ui/spinner';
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
        className="relative min-w-6 px-1 font-normal text-warning hover:text-warning"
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
        {summary.state === 'running' && <Spinner aria-hidden className="size-3 text-muted-foreground" />}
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

const ON_HOVER =
  'opacity-0 group-hover/head:opacity-100 group-has-focus-visible/head:opacity-100 pointer-events-none group-hover/head:pointer-events-auto group-has-focus-visible/head:pointer-events-auto';

type HomeProps = Pick<Props, 'group' | 'openHome'> & { name: string; reserved: boolean };

/** The button covers the whole row, under the arrow and the tools. */
function HomeButton({ group, name, reserved, openHome }: HomeProps) {
  const work = useSharedWork(group.id);
  const cloud = group.project?.cloud;
  const shared = !!work?.project || (!!cloud && !!work?.snapshot?.projects.some((p) => p.id === cloud));
  const offline = isOffline(group);
  const states = [name, 'Coordinator', group.pinned && 'pinned', shared && 'shared', offline && 'offline'];
  return (
    <button
      type="button"
      data-testid={`project-home-${group.id}`}
      data-active={group.open || undefined}
      aria-label={group.project ? states.filter(Boolean).join(', ') : 'No project. Open Home'}
      className="flex min-w-0 items-center gap-2 text-left text-title font-medium text-sidebar-foreground outline-hidden after:absolute after:inset-0 after:rounded-md focus-visible:after:focus-line-inset"
      onClick={() => openHome(group)}
    >
      <Mark group={group} />
      <FadeLabel className={cn(offline && 'text-muted-foreground')}>{name}</FadeLabel>
      {group.project && <RoleLabel className="-ml-2">Coordinator</RoleLabel>}
      {shared && <Cloud aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />}
      {offline && <CloudOff aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />}
      {group.pinned && <Pin aria-hidden className="size-3 shrink-0 fill-current text-muted-foreground" />}
      {/* The label keeps clear of the tools before they show, so it stays as it is when they do. */}
      {!reserved && (
        <span
          aria-hidden
          className="-ml-2 w-18 shrink-99 group-hover/head:hidden group-has-focus-visible/head:hidden"
        />
      )}
    </button>
  );
}

/** Beside the name. An open project shows its own only while the row is pointed at or focused. */
function Fold({ group, name }: { group: ProjectGroup; name: string }) {
  const setFolded = useSidebarPrefs((s) => s.setFolded);
  return (
    <span className={cn('relative shrink-0', !group.pinned && '-ml-1.25', !group.folded && ON_HOVER)}>
      <Tool
        label={`${group.folded ? 'Expand' : 'Collapse'} ${name}`}
        testId={`project-fold-${group.id}`}
        aria-expanded={!group.folded}
        onClick={() => setFolded(group.id, !group.folded)}
      >
        {group.folded ? <ChevronRight /> : <ChevronDown />}
      </Tool>
    </span>
  );
}

function openMenu(e: React.MouseEvent<HTMLButtonElement>) {
  const { left, bottom } = e.currentTarget.getBoundingClientRect();
  const at = { bubbles: true, cancelable: true, clientX: left, clientY: bottom };
  e.currentTarget.closest('[data-project-trigger]')?.dispatchEvent(new MouseEvent('contextmenu', at));
}

type ToolsProps = Pick<Props, 'group' | 'showBots' | 'startSession'> & { name: string; reserved: boolean };

function Tools({ group, name, reserved, showBots, startSession }: ToolsProps) {
  return (
    <div
      className={cn(
        'flex items-center',
        reserved ? 'relative' : 'absolute right-0 group-hover/head:relative group-has-focus-visible/head:relative',
        ON_HOVER,
      )}
    >
      {group.project && isHere(group.project) && (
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
        onClick={openMenu}
      >
        <Ellipsis />
      </Button>
    </div>
  );
}

/** A name that stays at the top of the list lies on a strip. */
export const PARKED =
  'relative data-parked:before:pointer-events-none data-parked:before:absolute data-parked:before:inset-0 data-parked:before:bg-sidebar-foreground/4';

export function ProjectHeader({ group, foldable, openHome, showBots, startSession, openChat, remove }: Props) {
  const name = group.project?.name ?? 'No project';
  const folds = foldable && !group.empty;
  const reserved = folds && group.folded;
  return (
    <ProjectMenu group={group} remove={remove}>
      <div className={cn(!group.rows.length && 'pb-3.5')}>
        <SidebarGroupLabel data-project-head="" className={cn('group/head h-7.5 rounded-none bg-sidebar px-2', PARKED)}>
          <div
            className={cn(
              'relative flex h-full min-w-0 flex-1 items-center gap-1 rounded-md px-2 group-hover/head:bg-sidebar-accent group-data-[state=open]/trigger:bg-sidebar-accent',
              group.open && 'bg-chrome-selected group-hover/head:bg-chrome-selected',
            )}
          >
            <HomeButton {...{ group, name, reserved, openHome }} />
            {folds && <Fold group={group} name={name} />}
            <div className="-mr-1.25 ml-auto flex shrink-0 items-center">
              {/* A folded project shows its arrow at rest, so the tools' room is kept: a long name can't push it away. */}
              <Tools {...{ group, name, reserved, showBots, startSession }} />
              <Summary group={group} name={name} openChat={openChat} />
            </div>
          </div>
        </SidebarGroupLabel>
      </div>
    </ProjectMenu>
  );
}
