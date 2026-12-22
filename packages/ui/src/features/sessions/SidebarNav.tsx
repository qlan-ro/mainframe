/** The sidebar's fixed rows: Home, Tasks and New session, above the projects. */
import type { ComponentProps, ReactNode } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { House, ListChecks, SquarePen, type LucideIcon } from 'lucide-react';
import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { FadeLabel } from '@/components/ui/fade-label';
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { chordHint } from '@/features/shortcuts/chord-hint';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useUiPrefs } from '@/store/ui-prefs';
import { useBotDirectory, useOpenBot } from '../projects/bot-directory';
import { isWorkspace } from '../project-workers/workspace-access';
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
  const open = useOpenBot();
  const active = useAuiState((s) => s.threadListItem?.remoteId);
  const { data } = useBotDirectory(MY_WORK);
  const waiting = useWaitingCount();
  return (
    <NavRow
      icon={House}
      label="Home"
      data-testid="sidebar-action-home"
      isActive={!!active && !!data?.bots.some((bot) => bot.chatId === active)}
      onClick={() => void open(MY_WORK)}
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
  return (
    <SidebarMenu className="gap-0">
      {!isWorkspace(getActiveDaemon().id) && <HomeRow />}
      <NavRow icon={ListChecks} label="Tasks" data-testid="sidebar-action-tasks" onClick={() => setView('tasks')} />
      <NewSessionRow />
    </SidebarMenu>
  );
}
