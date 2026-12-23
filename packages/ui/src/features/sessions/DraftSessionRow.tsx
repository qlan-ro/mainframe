/**
 * The session being written, as the first row of its project. It reads as a
 * session row that hasn't happened yet: a title, a fixed "now" for its time, and
 * a discard that takes the time's place on hover.
 */
import type { MouseEvent } from 'react';
import { XIcon } from 'lucide-react';
import { Hint } from '@/components/ui/hint';
import { SidebarMenu, SidebarMenuAction, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import { FadeLabel } from '@/components/ui/fade-label';
import type { DraftRowState } from './sidebar/use-draft-row';

interface DraftSessionRowProps extends Pick<DraftRowState, 'selected' | 'onSelect' | 'onDiscard'> {
  /** Absent for a draft without a project. */
  projectName?: string;
}

export function DraftSessionRow({ projectName = 'No project', selected, onSelect, onDiscard }: DraftSessionRowProps) {
  const discard = (e: MouseEvent) => {
    // The row is the select target; the discard must not also open the draft.
    e.stopPropagation();
    e.preventDefault();
    onDiscard();
  };

  return (
    <SidebarMenu className="pl-6.5 @max-[250px]/tree:pl-6">
      <SidebarMenuItem>
        <Hint label="Draft — clears if you leave without sending">
          <SidebarMenuButton
            data-testid="sessions-draft-row"
            size="sm"
            isActive={selected}
            onClick={onSelect}
            className="py-0 pr-2! pl-2 font-normal! hover:bg-sidebar-accent data-active:bg-chrome-selected data-active:hover:bg-chrome-selected"
          >
            <FadeLabel
              data-testid="sessions-draft-row-title"
              className={cn('flex-1 text-body', selected ? 'text-sidebar-foreground' : 'text-ink-secondary')}
            >
              New session
            </FadeLabel>
            <span className="sr-only">, {projectName},</span>
            <span
              className={cn(
                'shrink-0 text-xs tabular-nums transition-opacity group-focus-within/menu-item:opacity-0 group-hover/menu-item:opacity-0 motion-reduce:transition-none',
                selected ? 'text-sidebar-foreground/80' : 'text-muted-foreground',
              )}
            >
              now
            </span>
          </SidebarMenuButton>
        </Hint>
        <SidebarMenuAction
          showOnHover
          data-testid="sessions-draft-row-discard"
          aria-label="Discard draft"
          onClick={discard}
        >
          <XIcon />
        </SidebarMenuAction>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
