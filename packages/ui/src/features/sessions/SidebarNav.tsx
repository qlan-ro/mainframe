/** The sidebar's fixed rows: Home, Tasks and New session, above the projects. */
import type { ComponentProps, ReactNode } from 'react';
import { House, ListChecks, SquarePen, type LucideIcon } from 'lucide-react';
import { FadeLabel } from '@/components/ui/fade-label';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { chordHint } from '@/features/shortcuts/chord-hint';
import { useUiPrefs } from '@/store/ui-prefs';
import { useHome } from '../projects/use-home';
import { takeTurn } from './navigation-turn';
import { useStartNewSession } from './new-thread/use-start-new-session';
import { useWaitingCount } from './sidebar/use-waiting-count';

interface NavRowProps extends ComponentProps<typeof SidebarMenuButton> {
  icon: LucideIcon;
  label: string;
  trailing?: ReactNode;
}

function NavRow({ icon: Icon, label, trailing, ...props }: NavRowProps) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        className="gap-2.5 pr-2 text-body data-active:bg-chrome-selected data-active:font-normal data-active:hover:bg-chrome-selected"
        {...props}
      >
        <Icon className="text-ink-secondary" />
        <FadeLabel className="flex-1">{label}</FadeLabel>
        {trailing}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function HomeRow() {
  const { open, selected } = useHome();
  const waiting = useWaitingCount();
  return (
    <NavRow
      icon={House}
      label="Home"
      data-testid="sidebar-action-home"
      isActive={selected}
      onClick={() => void open()}
      trailing={
        waiting > 0 && (
          <span data-testid="sidebar-home-waiting" className="shrink-0 text-meta text-warning tabular-nums">
            {waiting} waiting
          </span>
        )
      }
    />
  );
}

/** ONE CLICK, always; the tour's primary anchor. */
export function NewSessionRow() {
  return (
    <NavRow
      icon={SquarePen}
      label="New session"
      data-testid="sidebar-action-new-thread"
      data-tut="new-session"
      onClick={useStartNewSession()}
      trailing={<span className="shrink-0 text-meta text-muted-foreground">{chordHint('sessions.new')}</span>}
    />
  );
}

export function SidebarNav() {
  const setView = useUiPrefs((s) => s.setSidebarView);
  const openTasks = () => {
    takeTurn();
    setView('tasks');
  };
  return (
    <SidebarMenu className="gap-0">
      <HomeRow />
      <NavRow
        icon={ListChecks}
        label="Tasks"
        data-testid="sidebar-action-tasks"
        data-tut="kanban"
        onClick={openTasks}
      />
      <NewSessionRow />
    </SidebarMenu>
  );
}
