/**
 * Project settings → Bots: which of my workers my coordinator and private
 * specialists run on (D57). Only mine; a shared bot runs on its project worker.
 */
import type { BotDirectory } from '@qlan-ro/mainframe-types';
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
import { choiceLabel, useWorkerChoices, WorkerSelect, type WorkerChoice } from './WorkerSelect';

function Row({ name, worker, testId }: { name: string; worker: string; testId: string }) {
  return (
    <li className="flex items-center justify-between gap-3" data-testid={testId}>
      <span className="min-w-0 truncate">{name}</span>
      <span className="shrink-0 text-muted-foreground">{worker}</span>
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
            <Row key={b.id} name={b.name} worker={here} testId={`placement-bot-${b.id}`} />
          ))}
          {remote.map((b) => (
            <Row
              key={`${b.workerId}:${b.botId}`}
              name={b.name}
              worker={choiceLabel(choices, b.workerId)}
              testId={`placement-bot-${b.botId}`}
            />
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
