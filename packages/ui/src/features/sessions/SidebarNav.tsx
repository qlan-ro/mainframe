/** The sidebar's fixed rows: Home, Tasks and New session, above the projects. */
import type { ComponentProps, ReactNode } from 'react';
import { useIndexHintsStore } from '../shortcuts/index-hints';
import { useTasksModal } from '../tasks/use-tasks-modal';
import { DraftSessionRow } from './DraftSessionRow';
import type { DraftRowState } from './sidebar/use-draft-row';
import { CircleAlert, House, Plus, ListChecks, SquarePen, type LucideIcon } from 'lucide-react';
import { FadeLabel } from '@/components/ui/fade-label';
import { Hint } from '@/components/ui/hint';
import { SidebarMenu, SidebarMenuAction, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { useKeybindingsStore } from '@/features/shortcuts/keybindings-store';
import { chordHint } from '@/features/shortcuts/chord-hint';
import { useUiPrefs } from '@/store/ui-prefs';
import { RoleLabel } from '../projects/RoleLabel';
import { useHome } from '../projects/use-home';
import { takeTurn } from './navigation-turn';
import { useStartNewSession } from './new-thread/use-start-new-session';
import { useWaitingCount } from './sidebar/use-waiting-count';

interface NavRowProps extends ComponentProps<typeof SidebarMenuButton> {
  icon: LucideIcon;
  label: string;
  /** Whose page it opens. */
  who?: string;
  trailing?: ReactNode;
  action?: ReactNode;
}

function NavRow({ icon: Icon, label, who, trailing, action, ...props }: NavRowProps) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        size="sm"
        className="gap-2.25 pr-2 pl-2.25 text-body group-hover/menu-item:bg-sidebar-accent data-active:bg-chrome-selected data-active:font-normal data-active:hover:bg-chrome-selected"
        {...props}
      >
        <Icon className="text-ink-secondary" />
        <span className="flex min-w-0 flex-1 items-baseline">
          <FadeLabel>{label}</FadeLabel>
          {who && <RoleLabel>{who}</RoleLabel>}
        </span>
        {trailing}
      </SidebarMenuButton>
      {action}
    </SidebarMenuItem>
  );
}

function HomeRow() {
  const chord = useKeybindingsStore(() => chordHint('app.home'));
  const { open, selected } = useHome();
  const hints = useIndexHintsStore((s) => s.revealed);
  const waiting = useWaitingCount();
  return (
    <NavRow
      icon={House}
      label="Home"
      who="Personal assistant"
      data-testid="sidebar-action-home"
      isActive={selected}
      onClick={() => void open()}
      trailing={
        hints ? (
          <span className="text-meta text-muted-foreground">{chord}</span>
        ) : (
          waiting > 0 && (
            <span
              data-testid="sidebar-home-waiting"
              className="flex shrink-0 items-center gap-1 text-meta text-warning tabular-nums"
            >
              <CircleAlert aria-hidden className="size-3.5" />
              {waiting}
              <span className="sr-only"> waiting</span>
            </span>
          )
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
      trailing={<NavKeys id="sessions.new" />}
    />
  );
}

export function SidebarNav({ draft, projectName }: { draft?: DraftRowState; projectName?: string }) {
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
        trailing={<NavKeys id="app.tasks" />}
        action={
          <Hint label={<QuickTaskLabel />} side="bottom">
            <SidebarMenuAction
              aria-label="Quick task"
              data-testid="sidebar-quick-task"
              showOnHover
              onClick={() => useTasksModal.getState().openQuick()}
            >
              <Plus />
            </SidebarMenuAction>
          </Hint>
        }
      />
      {draft?.model ? <DraftSessionRow {...draft} projectName={projectName} /> : <NewSessionRow />}
    </SidebarMenu>
  );
}

/** Its key stays in the label: over the small plus it would cover the row while ⌘ is held. */
function QuickTaskLabel() {
  const chord = useKeybindingsStore(() => chordHint('app.quick-task'));
  return <>Quick task {chord && <kbd>{chord}</kbd>}</>;
}

function NavKeys({ id }: { id: 'sessions.new' | 'app.tasks' }) {
  const chord = useKeybindingsStore(() => chordHint(id));
  const shown = useIndexHintsStore((s) => s.revealed);
  return (
    <span
      className="shrink-0 text-meta text-muted-foreground opacity-0 group-hover/menu-item:opacity-100 group-focus-within/menu-item:opacity-100 data-[shown=true]:opacity-100"
      data-shown={shown}
    >
      {chord}
    </span>
  );
}
