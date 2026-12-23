/**
 * The rail's My Work shortcut (D53, J12): the same personal assistant the
 * sidebar's My Work row opens, reachable while the sidebar is collapsed. On a
 * shared project workspace it opens nothing there and explains why instead.
 */
import { useState, useSyncExternalStore } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { CalendarCheck } from 'lucide-react';
import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover';
import { getActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';
import { mfToast } from '@/lib/toast';
import { useSwitchToWorker } from '@/features/daemon/use-switch-to-worker';
import { useBotDirectory, useOpenBot } from '@/features/projects/bot-directory';
import { isPaired } from '@/features/projects/placement/open-placed';
import { ASSISTANT, preferredWorker, usePlacement } from '@/features/projects/placement/placement-store';
import { choiceLabel, useWorkerChoices } from '@/features/projects/placement/WorkerSelect';
import { NavRailButton } from './NavRailButton';

const LABEL = 'My Work';

function PersonalMyWork() {
  const open = useOpenBot();
  const active = useAuiState((s) => s.threadListItem?.remoteId);
  const { data } = useBotDirectory(MY_WORK);
  const selected = !!active && !!data?.bots.some((bot) => bot.chatId === active);
  return (
    <NavRailButton
      testId="shell-rail-my-work"
      label={LABEL}
      icon={CalendarCheck}
      selected={selected}
      onClick={() => void open(MY_WORK)}
    />
  );
}

/** The personal worker My Work would open on: where it already lives, else the chosen one. */
function usePersonalWorker() {
  const workerId = usePlacement((p) => p.pins[ASSISTANT]?.workerId ?? preferredWorker(p));
  const choices = useWorkerChoices();
  if (!isPaired(workerId) || isWorkspace(workerId)) return undefined;
  return { id: workerId, label: choiceLabel(choices, workerId) };
}

function WorkspaceMyWork() {
  const [open, setOpen] = useState(false);
  const worker = usePersonalWorker();
  const switchToWorker = useSwitchToWorker();
  const leave = (id: string) => {
    setOpen(false);
    void switchToWorker(id).catch((error: unknown) =>
      mfToast.error('Couldn’t switch worker', { description: error instanceof Error ? error.message : undefined }),
    );
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <NavRailButton testId="shell-rail-my-work" label={LABEL} icon={CalendarCheck} />
      </PopoverTrigger>
      <PopoverContent side="right" align="start" data-testid="shell-rail-my-work-unavailable">
        <PopoverHeader>
          <PopoverTitle>My Work is personal</PopoverTitle>
          <PopoverDescription>
            It isn’t available on a shared project worker. Your assistant and Today stay on your personal worker.
          </PopoverDescription>
        </PopoverHeader>
        {worker ? (
          <Button
            size="sm"
            className="self-start"
            data-testid="shell-rail-my-work-switch"
            onClick={() => leave(worker.id)}
          >
            Switch to {worker.label}
          </Button>
        ) : (
          <PopoverDescription>Choose a personal worker in Account and workers.</PopoverDescription>
        )}
      </PopoverContent>
    </Popover>
  );
}

export function RailMyWork() {
  const daemon = useSyncExternalStore(subscribeActiveDaemon, getActiveDaemon);
  return isWorkspace(daemon.id) ? <WorkspaceMyWork /> : <PersonalMyWork />;
}
