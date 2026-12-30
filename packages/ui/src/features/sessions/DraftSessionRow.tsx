import type { MouseEvent } from 'react';
import { SquarePen, XIcon } from 'lucide-react';
import { SidebarMenuAction, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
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
      <SidebarMenuButton
        data-testid="sessions-draft-row"
        size="sm"
        isActive={selected}
        onClick={onSelect}
        className="gap-2.25 pr-2 pl-2.25 group-has-data-[sidebar=menu-action]/menu-item:pr-2 text-body data-active:bg-chrome-selected data-active:font-normal data-active:hover:bg-chrome-selected"
      >
        <SquarePen className="text-ink-secondary" />
        <span data-testid="sessions-draft-row-title" className="shrink-0">
          New session
        </span>{' '}
        <FadeLabel className="ml-auto text-meta text-muted-foreground group-focus-within/menu-item:pr-5 group-hover/menu-item:pr-5">
          {selected ? projectName : 'Draft'}
        </FadeLabel>
      </SidebarMenuButton>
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
