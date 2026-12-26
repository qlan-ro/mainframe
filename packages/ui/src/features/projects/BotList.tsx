import { StateRow } from '@/features/shared/StateRow';
import { useState, type ReactNode } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { Plus } from 'lucide-react';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { Hint } from '@/components/ui/hint';
import { SidebarContent, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { useProjectsStore } from '@/store/projects';
import { ProjectAvatar } from '../sessions/ProjectAvatar';
import { projectColor } from '../sessions/sidebar/project-color';
import { SharedBotRows, useSharedBots } from '../shared-bots';
import { useBotDirectory, useOpenBot } from './bot-directory';
import { NewBotDialog } from './NewBotDialog';
import { useRemoteBots } from './placement/mac-bots';
import type { RemoteBot } from './placement/placement-store';
import { RemoteBotRows } from './placement/RemoteBotRows';
import { useActiveWorkerId } from './placement/worker-client';
import { useProjectSettings } from './project-settings-store';

const row = 'text-body data-active:bg-chrome-selected data-active:font-normal';

function Heading({ children, action }: { children: string; action?: ReactNode }) {
  return (
    <div className="mt-2 flex h-8 shrink-0 items-center pr-2 pl-4 text-meta font-medium text-muted-foreground">
      <h3 className="flex-1">{children}</h3>
      {action}
    </div>
  );
}

function YourBots({ id, remote, close }: { id: string; remote: number; close: () => void }) {
  const { data, error, reload } = useBotDirectory(id);
  const active = useAuiState((s) => s.threadListItem?.remoteId);
  const open = useOpenBot();
  const pick = (bot: ProjectBot | RemoteBot) => {
    void open(id, bot);
    close();
  };
  const own = data?.bots.filter((bot) => !bot.coordinator && !bot.removedAt) ?? [];
  return (
    <>
      {error && (
        <div className="px-4">
          <StateRow
            state="failed"
            message="Couldn’t load bots"
            reason="no answer"
            onRetry={reload}
            testId={`bots-retry-${id}`}
          />
        </div>
      )}
      {!data && !error && (
        <div className="px-4">
          <StateRow state="loading" message="Loading bots…" onRetry={reload} testId={`bots-loading-retry-${id}`} />
        </div>
      )}
      {own.length + remote > 0 && (
        <SidebarMenu aria-label="Your bots" className="gap-0 px-2">
          {own.map((bot) => (
            <SidebarMenuItem key={bot.id}>
              <SidebarMenuButton
                size="sm"
                className={row}
                isActive={!!active && bot.chatId === active}
                data-testid={`project-bot-${id}-${bot.id}`}
                onClick={() => pick(bot)}
              >
                <FadeLabel className="flex-1">{bot.name}</FadeLabel>
                {bot.personal && <span className="shrink-0 text-meta text-muted-foreground">In all projects</span>}
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
          <RemoteBotRows projectId={id} open={pick} />
        </SidebarMenu>
      )}
    </>
  );
}

function CoordinatorRow({ id, name, close }: { id: string; name: string; close: () => void }) {
  const openHome = useOpenBot();
  return (
    <SidebarMenu className="gap-0 px-2">
      <SidebarMenuItem>
        <SidebarMenuButton
          size="sm"
          className="my-0.5 h-7.5 text-body font-medium"
          data-testid={`project-bots-home-${id}`}
          onClick={() => {
            void openHome(id);
            close();
          }}
        >
          <ProjectAvatar name={name} color={projectColor(id)} />
          <FadeLabel className="flex-1">{name}</FadeLabel>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

function SettingsRow({ id, close }: { id: string; close: () => void }) {
  const open = useProjectSettings((s) => s.open);
  return (
    <SidebarMenu className="mt-1 border-t px-2 pt-1">
      <SidebarMenuItem>
        <SidebarMenuButton
          size="sm"
          className="text-body"
          data-testid={`project-bots-settings-${id}`}
          onClick={() => {
            open(id, 'bots');
            close();
          }}
        >
          Bot settings
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

export function BotList({ id, close }: { id: string; close: () => void }) {
  const name = useProjectsStore((s) => s.projects.find((p) => p.id === id)?.name);
  const remote = useRemoteBots({ workerId: useActiveWorkerId(), projectId: id }).length;
  const shared = useSharedBots(id).length;
  const [creating, setCreating] = useState(false);
  if (name == null) return null;
  const add = (
    <Hint label={`New bot in ${name}`}>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={`New bot in ${name}`}
        data-testid={`project-new-bot-${id}`}
        onClick={() => setCreating(true)}
      >
        <Plus />
      </Button>
    </Hint>
  );
  return (
    <SidebarContent data-testid="project-bots" className="max-h-80 gap-0">
      {creating && <NewBotDialog id={id} close={() => setCreating(false)} />}
      <CoordinatorRow id={id} name={name} close={close} />
      <Heading action={add}>Your bots</Heading>
      <YourBots id={id} remote={remote} close={close} />
      {shared > 0 && (
        <>
          <Heading>Shared bots</Heading>
          <SidebarMenu className="gap-0 px-2">
            <SharedBotRows localId={id} onOpen={close} />
          </SidebarMenu>
        </>
      )}
      <SettingsRow id={id} close={close} />
    </SidebarContent>
  );
}
