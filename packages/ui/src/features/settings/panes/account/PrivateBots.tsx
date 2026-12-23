/** Where new private bot conversations start (D57). A choice here never moves one that already has a message. */
import { workerInSentence } from '@/lib/daemon/local-target';
import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { useDirectoryEntries } from '@/features/projects/bot-directory';
import {
  ASSISTANT,
  defaultWorkerOf,
  setAssistantWorker,
  setDefaultWorker,
  usePlacement,
} from '@/features/projects/placement/placement-store';
import { useStartedLock } from '@/features/projects/placement/use-started-lock';
import { useActiveWorkerId } from '@/features/projects/placement/worker-client';
import { choiceLabel, useWorkerChoices, WorkerSelect } from '@/features/projects/placement/WorkerSelect';

function useAssistantLock() {
  const workerId = useActiveWorkerId();
  const home = useDirectoryEntries()
    .get(MY_WORK)
    ?.data?.bots.find((b) => b.coordinator);
  return useStartedLock(ASSISTANT, { workerId, projectId: MY_WORK }, home?.chatId);
}

export function PrivateBots() {
  const choices = useWorkerChoices();
  const placement = usePlacement();
  const fallback = defaultWorkerOf(placement);
  const pinned = useAssistantLock();
  return (
    <section aria-labelledby="private-bots" className="border-t border-border pt-5">
      <h3 id="private-bots" className="mb-1 text-sm font-semibold text-foreground">
        Private bots
      </h3>
      <div className="divide-y divide-border *:py-3">
        <WorkerSelect
          label="Default worker"
          note="For new private bots. Existing conversations stay where they are."
          testId="placement-default-worker"
          choices={choices}
          value={fallback}
          onChange={(id) => id && setDefaultWorker(id)}
        />
        <WorkerSelect
          label="Personal assistant"
          note={
            pinned
              ? `Your chat started on ${workerInSentence(choiceLabel(choices, pinned.workerId))} and stays there.`
              : 'Where your assistant runs.'
          }
          testId="placement-assistant-worker"
          choices={choices}
          value={pinned?.workerId ?? placement.assistantWorker}
          defaultWorker={fallback}
          disabled={!!pinned}
          onChange={setAssistantWorker}
        />
      </div>
    </section>
  );
}
