import { StateRow } from '@/features/shared/StateRow';
import { useState } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { FadeLabel } from '@/components/ui/fade-label';
import { SidebarContent, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar';
import { useProjectsStore } from '@/store/projects';
import { SharedBotRows, useSharedBots } from '../shared-bots';
import { useBotDirectory, useOpenBot, useProjectlessBots } from './bot-directory';
import { NewBotOnOpen } from './NewBotOnOpen';
import { useProjectBotsElsewhere } from './placement/mac-bots';
import { useProjectlessElsewhere } from './placement/projectless-bots';
import type { RemoteBot } from './placement/placement-store';
import { RemoteBotRows } from './placement/RemoteBotRows';
import { useActiveWorkerId } from './placement/worker-client';
import { useOpenSettingsHere } from './open-settings-here';

const row = 'text-body data-active:bg-chrome-selected data-active:font-normal';

function Heading({ children }: { children: string }) {
  return (
    <div className="mt-2 flex h-8 shrink-0 items-center pr-2 pl-4 text-meta font-medium text-muted-foreground">
      <h3 className="flex-1">{children}</h3>
    </div>
  );
}

function OwnBots({ id, label, remote, close }: { id: string; label: string; remote: RemoteBot[]; close: () => void }) {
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
      {own.length + remote.length > 0 && (
        <SidebarMenu aria-label={label} className="gap-0 px-2">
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
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
          <RemoteBotRows projectId={id} bots={remote} open={pick} />
        </SidebarMenu>
      )}
    </>
  );
}

function CoordinatorRow({ id, close }: { id: string; close: () => void }) {
  const openHome = useOpenBot();
  const coordinator = useBotDirectory(id).data?.bots.find((bot) => bot.coordinator);
  if (!coordinator) return null;
  return (
    <SidebarMenu className="gap-0 px-2">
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
          <FadeLabel className="flex-1">{coordinator.name}</FadeLabel>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

function ActionRows({ id, create, close }: { id: string; create: () => void; close: () => void }) {
  const open = useOpenSettingsHere();
  return (
    <SidebarMenu className="mt-1 gap-0 border-t px-2 pt-1">
      <SidebarMenuItem>
        <SidebarMenuButton size="sm" className="text-body" data-testid={`project-new-bot-${id}`} onClick={create}>
          New bot…
        </SidebarMenuButton>
      </SidebarMenuItem>
      <SidebarMenuItem>
        <SidebarMenuButton
          size="sm"
          className="text-body"
          data-testid={`project-bots-settings-${id}`}
          onClick={() => {
            void open(id, 'bots');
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
  const known = useProjectsStore((s) => s.projects.some((p) => p.id === id));
  const workerId = useActiveWorkerId();
  const remote = useProjectBotsElsewhere({ workerId, projectId: id });
  const projectless = useProjectlessElsewhere(workerId);
  const hasProjectless = useProjectlessBots().length + projectless.length > 0;
  const shared = useSharedBots(id).length;
  const [creating, setCreating] = useState(false);
  if (!known) return null;
  return (
    <SidebarContent data-testid="project-bots" className="max-h-80 gap-0">
      {creating && <NewBotOnOpen id={id} close={() => setCreating(false)} />}
      <Heading>Your bots</Heading>
      <CoordinatorRow id={id} close={close} />
      <OwnBots id={id} label="Your bots" remote={remote} close={close} />
      {hasProjectless && (
        <>
          <Heading>No project</Heading>
          <OwnBots id={NO_PROJECT} label="No project" remote={projectless} close={close} />
        </>
      )}
      {shared > 0 && (
        <>
          <Heading>Shared bots</Heading>
          <SidebarMenu className="gap-0 px-2">
            <SharedBotRows localId={id} onOpen={close} />
          </SidebarMenu>
        </>
      )}
      <ActionRows id={id} create={() => setCreating(true)} close={close} />
    </SidebarContent>
  );
}
