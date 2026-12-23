/** One chat under its project: a session of this worker, or a chat from somewhere else. */
import { memo } from 'react';
import { PinIcon } from 'lucide-react';
import type { TagColor } from '@qlan-ro/mainframe-types';
import { FadeLabel } from '@/components/ui/fade-label';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import { SessionRow } from '../sessions/SessionRow';
import { useColumnGuest } from '../sessions/new-thread/column-guest';
import { SessionRowTrailing } from '../sessions/SessionRowStatus';
import { WorkerSessionRow } from '../sessions/WorkerSessionRow';
import { isPinned, type ChatRow, type LinkedTreeRow } from './project-tree';

function LinkedRow({ row }: { row: LinkedTreeRow }) {
  const selected = useColumnGuest()?.row === row.key;
  const says = [row.person, row.offline ? 'offline' : undefined].filter(Boolean).join(', ');
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="sm"
        isActive={selected}
        aria-current={selected || undefined}
        className="py-0 pr-2! pl-2 font-normal! hover:bg-sidebar-accent data-active:bg-chrome-selected data-active:hover:bg-chrome-selected"
        aria-label={says ? `${row.title}, ${says}` : row.title}
        data-testid={`linked-chat-${row.key}`}
        onClick={row.open}
      >
        <FadeLabel
          className={cn(
            'flex-1 text-body',
            row.offline ? 'text-muted-foreground' : selected ? 'text-sidebar-foreground' : 'text-ink-secondary',
          )}
        >
          {row.title}
        </FadeLabel>
        <SessionRowTrailing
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
}

export const ChatTreeRow = memo(function ChatTreeRow({ row, projectName, colorOf }: Props) {
  return (
    <div className="relative pl-6.5 @max-[250px]/tree:pl-6">
      {isPinned(row) && (
        <PinIcon
          aria-hidden
          data-testid="sessions-row-pinned"
          className="absolute top-2 left-1.5 size-3 fill-current text-muted-foreground"
        />
      )}
      <SidebarMenu className="gap-0">
        {row.kind === 'linked' && row.session && <WorkerSessionRow row={row} session={row.session} />}
        {row.kind === 'linked' && !row.session && <LinkedRow row={row} />}
        {row.kind === 'session' && (
          <SessionRow
            item={row.item}
            title={row.title}
            offline={row.offline}
            depth={row.depth}
            colorOf={colorOf}
            projectName={projectName}
          />
        )}
      </SidebarMenu>
    </div>
  );
});
