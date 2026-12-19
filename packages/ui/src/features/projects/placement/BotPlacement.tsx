/**
 * Project settings → Bots: which of my workers my coordinator and private
 * specialists run on (D57). Only mine; a shared bot runs on its project worker.
 */
import { useState } from 'react';
import type { BotDirectory } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import {
  coordinatorSlot,
  defaultWorkerOf,
  originKey,
  setCoordinatorWorker,
  usePlacement,
  type Origin,
} from './placement-store';
import { useStartedLock } from './use-started-lock';
import { useRemoteBots } from './mac-bots';
import { MacBotsLink } from './MacBotsLink';
import { useActiveWorkerId } from './worker-client';
import { SpecialistSettings, type SpecialistRef } from './SpecialistSettings';
import { choiceLabel, useWorkerChoices, WorkerSelect, type WorkerChoice } from './WorkerSelect';

function Row({ target, worker }: { target: SpecialistRef; worker: string }) {
  const [editing, edit] = useState(false);
  return (
    <li className="grid gap-2">
      <div className="flex items-center justify-between gap-3" data-testid={`placement-bot-${target.botId}`}>
        <span className="min-w-0 truncate">
          {target.name}
          {target.personal && <span className="text-muted-foreground"> · All my projects</span>}
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span className="text-muted-foreground">{worker}</span>
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={editing}
            aria-label={`${target.name} settings`}
            data-testid={`specialist-edit-${target.botId}`}
            onClick={() => edit(!editing)}
          >
            Settings
          </Button>
        </span>
      </div>
      {editing && <SpecialistSettings target={target} close={() => edit(false)} />}
    </li>
  );
}

function Coordinator({
  origin,
  homeChatId,
  choices,
}: {
  origin: Origin;
  homeChatId?: string | null;
  choices: WorkerChoice[];
}) {
  const override = usePlacement((p) => p.coordinators[originKey(origin)]);
  const fallback = usePlacement(defaultWorkerOf);
  const pinned = useStartedLock(coordinatorSlot(origin), origin, homeChatId);
  return (
    <div className="grid gap-1">
      <WorkerSelect
        label="Coordinator"
        testId="placement-coordinator"
        choices={choices}
        value={pinned ? pinned.workerId : override}
        defaultWorker={fallback}
        disabled={!!pinned}
        onChange={(workerId) => setCoordinatorWorker(origin, workerId)}
      />
      {pinned && (
        <p data-testid="placement-coordinator-pinned" className="text-meta text-muted-foreground">
          Your conversation started on {choiceLabel(choices, pinned.workerId)} and stays there.
        </p>
      )}
    </div>
  );
}

export function BotPlacement({
  projectId,
  projectName,
  directory,
}: {
  projectId: string;
  projectName: string;
  directory: BotDirectory;
}) {
  const activeId = useActiveWorkerId();
  const choices = useWorkerChoices();
  const origin = { workerId: activeId, projectId };
  const remote = useRemoteBots(origin);
  const here = choiceLabel(choices, activeId);
  const specialists = directory.bots.filter((b) => !b.coordinator && !b.shared);
  const home = directory.bots.find((b) => b.coordinator);
  return (
    <section aria-labelledby="placement-heading" data-testid="bot-placement" className="grid gap-3 text-body">
      <h3 id="placement-heading" className="font-medium">
        My bot workers
      </h3>
      <Coordinator origin={origin} homeChatId={home?.chatId} choices={choices} />
      <MacBotsLink origin={origin} projectName={projectName} />
      {(specialists.length > 0 || remote.length > 0) && (
        <ul className="grid gap-1" aria-label="Private specialists">
          {specialists.map((b) => (
            <Row
              key={b.id}
              target={{ workerId: activeId, projectId, botId: b.id, name: b.name, personal: b.personal }}
              worker={here}
            />
          ))}
          {remote.map((b) => (
            <Row key={`${b.workerId}:${b.botId}`} target={b} worker={choiceLabel(choices, b.workerId)} />
          ))}
        </ul>
      )}
      <p className="text-meta text-muted-foreground">
        A conversation stays on its worker after the first message. A specialist’s worker is chosen when you create it.
        Only you are affected.
      </p>
    </section>
  );
}
