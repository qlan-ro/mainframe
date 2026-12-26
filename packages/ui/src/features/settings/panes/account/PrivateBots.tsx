import { useRowMatch } from '../../settings-search';
import { SearchItem } from '../shared/SearchItem';
import { useWorkerSessions } from '@/features/sessions/runtime/worker-sessions';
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

function usePlacements() {
  const workers = useWorkerSessions((s) => s.workers);
  const choices = useWorkerChoices().map((c) =>
    workers[c.id]?.online === false ? { ...c, label: c.label + ' · Offline' } : c,
  );
  const placement = usePlacement();
  const fallback = defaultWorkerOf(placement);
  const pinned = useAssistantLock();
  return { choices, placement, fallback, pinned };
}

export function PrivateBots() {
  const { choices, placement, fallback, pinned } = usePlacements();
  const matches = useRowMatch('Private bots', 'Default worker Personal assistant');
  if (!matches) return null;
  if (
    choices.length === 1 &&
    [fallback, pinned?.workerId, placement.assistantWorker].every((id) => !id || id === choices[0]?.id)
  )
    return null;
  return (
    <section aria-labelledby="private-bots" className="border-t border-border pt-5">
      <h3 id="private-bots" className="mb-1 text-label font-medium text-muted-foreground">
        Private bots
      </h3>
      <div className="divide-y divide-border *:py-3">
        <SearchItem words="Private bots Default worker">
          <WorkerSelect
            label="Default worker"
            note="For new private bots. Existing conversations stay where they are."
            testId="placement-default-worker"
            choices={choices}
            value={fallback}
            onChange={(id) => id && setDefaultWorker(id)}
          />
        </SearchItem>
        <SearchItem words="Private bots Personal assistant">
          {pinned ? (
            <p className="text-body">
              Your chat started on {workerInSentence(choiceLabel(choices, pinned.workerId))} and stays there.
            </p>
          ) : (
            <WorkerSelect
              label="Personal assistant"
              note="Where your assistant runs."
              testId="placement-assistant-worker"
              choices={choices}
              value={placement.assistantWorker}
              defaultWorker={fallback}
              onChange={setAssistantWorker}
            />
          )}
        </SearchItem>
      </div>
    </section>
  );
}
