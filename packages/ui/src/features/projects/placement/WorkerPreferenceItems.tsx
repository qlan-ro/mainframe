/**
 * Account and workers: where new private bot conversations start (D57). A
 * choice here never moves a conversation that already has a message.
 */
import {
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu';
import { MY_WORK } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { useDirectoryEntries } from '../bot-directory';
import { useStartedLock } from './use-started-lock';
import { ASSISTANT, defaultWorkerOf, setAssistantWorker, setDefaultWorker, usePlacement } from './placement-store';
import { choiceLabel, useWorkerChoices, type WorkerChoice } from './WorkerSelect';

const FOLLOW = 'default';

interface ItemProps {
  testId: string;
  title: string;
  current: string;
  choices: WorkerChoice[];
  value: string;
  follow?: string;
  note?: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}

function PreferenceItem({ testId, title, current, choices, value, follow, note, disabled, onChange }: ItemProps) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger data-testid={testId} disabled={disabled}>
        <span className="flex min-w-0 flex-1 flex-col">
          <span>{title}</span>
          <span className="truncate text-xs text-muted-foreground">{note ?? current}</span>
        </span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          {follow != null && (
            <DropdownMenuRadioItem value={FOLLOW} data-testid={`${testId}-default`}>
              Default · {follow}
            </DropdownMenuRadioItem>
          )}
          {choices.map((c) => (
            <DropdownMenuRadioItem key={c.id} value={c.id} data-testid={`${testId}-${c.id}`}>
              {c.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

function useAssistantLock(activeId: string) {
  const home = useDirectoryEntries()
    .get(MY_WORK)
    ?.data?.bots.find((b) => b.coordinator);
  return useStartedLock(ASSISTANT, { workerId: activeId, projectId: MY_WORK }, home?.chatId);
}

export function WorkerPreferenceItems({ activeId }: { activeId: string }) {
  const choices = useWorkerChoices();
  const placement = usePlacement();
  const fallback = choiceLabel(choices, defaultWorkerOf(placement));
  const pinned = useAssistantLock(activeId);
  const assistant = placement.assistantWorker;
  return (
    <>
      <DropdownMenuLabel className="text-muted-foreground">Private bots start on</DropdownMenuLabel>
      <PreferenceItem
        testId="placement-default-worker"
        title="Default personal worker"
        current={fallback}
        choices={choices}
        value={defaultWorkerOf(placement)}
        onChange={setDefaultWorker}
      />
      <PreferenceItem
        testId="placement-assistant-worker"
        title="Personal assistant"
        current={assistant ? choiceLabel(choices, assistant) : `Default · ${fallback}`}
        note={pinned && `Stays on ${choiceLabel(choices, pinned.workerId)} after its first message`}
        disabled={!!pinned}
        choices={choices}
        value={assistant ?? FOLLOW}
        follow={fallback}
        onChange={(v) => setAssistantWorker(v === FOLLOW ? undefined : v)}
      />
    </>
  );
}
