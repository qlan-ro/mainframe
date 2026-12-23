/** A project's specialists, shown in place of the projects while one of them is being picked. */
import { useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { ArrowLeft, Bot, Plus } from 'lucide-react';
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

const row = 'text-body data-active:bg-chrome-selected data-active:font-normal';

function Specialists({ id, close }: { id: string; close: () => void }) {
  const { data, error, reload } = useBotDirectory(id);
  const active = useAuiState((s) => s.threadListItem?.remoteId);
  const open = useOpenBot();
  const remote = useRemoteBots({ workerId: useActiveWorkerId(), projectId: id }).length;
  const shared = useSharedBots(id).length;
  const pick = (bot: ProjectBot | RemoteBot) => {
    void open(id, bot);
    close();
  };
  const own = data?.bots.filter((bot) => !bot.coordinator && !bot.removedAt) ?? [];
  return (
    <>
      {error && (
        <Button variant="link" size="xs" className="self-start" data-testid={`bots-retry-${id}`} onClick={reload}>
          Couldn’t load bots. Retry
        </Button>
      )}
      {!data && !error && (
        <p role="status" className="px-2 py-1 text-meta text-muted-foreground">
          Loading bots…
        </p>
      )}
      {data && own.length + remote + shared === 0 && (
        <p className="px-2 py-1 text-meta text-muted-foreground">No specialists yet.</p>
      )}
      <SidebarMenu className="gap-0">
        {own.map((bot) => (
          <SidebarMenuItem key={bot.id}>
            <SidebarMenuButton
              size="sm"
              className={row}
              isActive={!!active && bot.chatId === active}
              data-testid={`project-bot-${id}-${bot.id}`}
              onClick={() => pick(bot)}
            >
              <Bot className="text-muted-foreground" />
              <FadeLabel className="flex-1">{bot.name}</FadeLabel>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
        <RemoteBotRows projectId={id} open={pick} />
        <SharedBotRows localId={id} onOpen={close} />
      </SidebarMenu>
    </>
  );
}

export function BotList({ id, close }: { id: string; close: () => void }) {
  const name = useProjectsStore((s) => s.projects.find((p) => p.id === id)?.name);
  const openHome = useOpenBot();
  const [creating, setCreating] = useState(false);
  if (name == null) return null;
  return (
    <SidebarContent data-testid="project-bots" className="gap-0 px-2 pt-1">
      {creating && <NewBotDialog id={id} close={() => setCreating(false)} />}
      <SidebarMenu className="gap-0">
        <SidebarMenuItem>
          <SidebarMenuButton size="sm" className="text-body" autoFocus data-testid="project-bots-back" onClick={close}>
            <ArrowLeft className="text-muted-foreground" />
            <FadeLabel className="flex-1">All projects</FadeLabel>
          </SidebarMenuButton>
        </SidebarMenuItem>
        <SidebarMenuItem>
          <SidebarMenuButton
            size="sm"
            className="text-body"
            data-testid={`project-bots-home-${id}`}
            onClick={() => {
              void openHome(id);
              close();
            }}
          >
            <ProjectAvatar name={name} color={projectColor(id)} size={16} />
            <FadeLabel className="flex-1">{name}</FadeLabel>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
      <div className="mt-2 flex h-8 shrink-0 items-center pl-2 text-meta font-medium text-muted-foreground">
        <FadeLabel className="flex-1">{name} bots</FadeLabel>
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
      </div>
      <Specialists id={id} close={close} />
    </SidebarContent>
  );
}
