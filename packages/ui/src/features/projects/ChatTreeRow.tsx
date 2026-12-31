/** One chat under its project: a session of this worker, or a chat from somewhere else. */
import { memo } from 'react';
import { PinIcon } from 'lucide-react';
import type { TagColor } from '@qlan-ro/mainframe-types';
import { FadeLabel } from '@/components/ui/fade-label';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import { SessionRow } from '../sessions/SessionRow';
import { useColumnGuest } from '../sessions/new-thread/column-guest';
import { runningTitle, SessionRowTrailing } from '../sessions/SessionRowStatus';
import { WorkerSessionRow } from '../sessions/WorkerSessionRow';
import { placedName } from '@qlan-ro/mainframe-client-core/sessions/view-model/placed-name';
import { isPinned, type ChatRow, type ChatState, type LinkedTreeRow } from './project-tree';
import type { ForkLine } from './session-sections';

/** The label replaces what the row's mark says. */
const STATES: Partial<Record<ChatState, string>> = { running: 'running', 'needs-you': 'needs you' };

function LinkedRow({ row, title }: { row: LinkedTreeRow; title: string }) {
  const selected = useColumnGuest()?.row === row.key;
  const says = row.offline ? 'offline' : STATES[row.state];
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="sm"
        isActive={selected}
        aria-current={selected || undefined}
        className="py-0 pr-2! pl-2 font-normal! hover:bg-sidebar-accent data-active:bg-chrome-selected data-active:hover:bg-chrome-selected"
        aria-label={[title, row.person, says].filter(Boolean).join(', ')}
        data-testid={`linked-chat-${row.key}`}
        onClick={row.open}
      >
        <FadeLabel
          className={cn(
            'flex-1 text-body',
            runningTitle(row),
            row.offline ? 'text-muted-foreground' : selected ? 'text-sidebar-foreground' : 'text-ink-secondary',
          )}
        >
          {title}
        </FadeLabel>
        <SessionRowTrailing
          runsInTitle
          rowKey={row.key}
          state={row.state}
          offline={row.offline}
          updatedAt={row.updatedAt}
          person={row.person}
        />
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

interface Props {
  row: ChatRow;
  projectName?: string;
  colorOf: (name: string) => TagColor;
  /** Listed away from its project's name. */
  alone?: boolean;
  /** Listed in an open project, along whose sessions a line runs. */
  inOpenProject?: boolean;
  fork?: ForkLine;
}

/** From under the project's mark, along its sessions. A pin stands in it. */
export function ProjectLine({ pinned = false }: { pinned?: boolean }) {
  const line = 'absolute left-4.25 w-px bg-sidebar-foreground/16';
  if (!pinned) return <span aria-hidden className={cn(line, 'inset-y-0')} />;
  return (
    <>
      <span aria-hidden className={cn(line, 'top-0 h-1.25')} />
      <span aria-hidden className={cn(line, 'top-5.75 bottom-0')} />
    </>
  );
}

/** From under the parent's name to a fork's own, past it while more forks follow. */
function ForkLines({ fork: { first, more, outer }, deep }: { fork: ForkLine; deep: boolean }) {
  const ink = 'pointer-events-none absolute border-muted-foreground/45';
  const at = deep ? 'left-13.5' : 'left-9.5';
  return (
    <>
      <span
        aria-hidden
        className={cn(ink, at, first ? '-top-1.25' : 'top-0', 'bottom-1/2 w-1.75 rounded-bl-md border-b border-l')}
      />
      {more && <span aria-hidden className={cn(ink, at, 'top-1.5 bottom-0 border-l')} />}
      {outer && <span aria-hidden className={cn(ink, 'inset-y-0 left-9.5 border-l')} />}
    </>
  );
}

export const ChatTreeRow = memo(function ChatTreeRow({ row, projectName, colorOf, alone, inOpenProject, fork }: Props) {
  const title = alone && row.bot ? placedName(row.title, projectName) : row.title;
  return (
    <div className="relative pl-6.5">
      {inOpenProject && <ProjectLine pinned={isPinned(row)} />}
      {isPinned(row) && (
        <PinIcon
          aria-hidden
          data-testid="sessions-row-pinned"
          className="absolute top-2 left-2.75 size-3 fill-current text-muted-foreground"
        />
      )}
      <SidebarMenu className="gap-0">
        {row.kind === 'linked' && row.session && <WorkerSessionRow row={row} session={row.session} title={title} />}
        {row.kind === 'linked' && !row.session && <LinkedRow row={row} title={title} />}
        {row.kind === 'session' && (
          <SessionRow
            item={row.item}
            title={row.title}
            shownTitle={title}
            offline={row.offline}
            depth={row.depth}
            colorOf={colorOf}
            projectName={projectName}
          />
        )}
      </SidebarMenu>
      {fork && row.kind === 'session' && <ForkLines fork={fork} deep={row.depth === 2} />}
    </div>
  );
});
