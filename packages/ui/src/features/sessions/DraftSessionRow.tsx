import type { MouseEvent } from 'react';
import { SquarePen, XIcon } from 'lucide-react';
import { Hint } from '@/components/ui/hint';
import { SidebarMenuAction, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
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
    <SidebarMenuItem>
      <Hint label="Return to draft">
        <SidebarMenuButton
          data-testid="sessions-draft-row"

          isActive={selected}
          onClick={onSelect}
          className="py-0 pr-2! pl-2 font-normal! hover:bg-sidebar-accent data-active:bg-chrome-selected data-active:hover:bg-chrome-selected"
        >
          <SquarePen />{' '}
          <FadeLabel
            data-testid="sessions-draft-row-title"
            className={cn('flex-1 text-body', selected ? 'text-sidebar-foreground' : 'text-ink-secondary')}
          >
            {selected ? 'New session' : 'Draft'} · {projectName}
          </FadeLabel>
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
  );
}
