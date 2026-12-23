import { useState, type ReactNode, type Ref } from 'react';
import { TURN_CONTEXT_LIMITS, type BotDirectory, type Project, type ProjectBot } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { isWorkspace } from '@/lib/daemon/workspace';
import { useDaemonPort } from '../../sessions/runtime/daemon-port-context';
import { SettingGroup } from '../../settings/panes/shared/SettingGroup';
import { SettingRow } from '../../settings/panes/shared/SettingRow';
import { refreshBots, saveInstructions, useOpenBot } from '../bot-directory';
import {
  coordinatorSlot,
  coordinatorWorker,
  defaultWorkerOf,
  originKey,
  setCoordinatorWorker,
  usePlacement,
  type Origin,
} from '../placement/placement-store';
import { useStartedLock } from '../placement/use-started-lock';
import { choiceLabel, useWorkerChoices, WorkerPicker } from '../placement/WorkerSelect';
import { workerApi, workerLabel } from '../placement/worker-client';
import { readMemory, writeMemory } from '../PrivateMemory';
import type { BotRow } from './bot-rows';
import { BotPlace } from './OtherBots';
import { TextDialog } from './TextDialog';

interface Props {
  project: Project;
  directory: BotDirectory;
  row: BotRow;
  coordinator: ProjectBot;
  origin: Origin;
  /** The project has private bots it can suggest work for. */
  handsOut: boolean;
  menu: ReactNode;
  /** Where this person's memory for the project is kept. */
  memoryKey: string;
  reload: () => void;
  showGeneral: () => void;
  /** The first control, where the project's header leads. */
  firstRef: Ref<HTMLButtonElement>;
}
type RowProps = Omit<Props, 'row' | 'menu'>;

const preview = (text: string, empty: string) => (
  <span className="block truncate">{text.trim().split('\n', 1)[0] || empty}</span>
);

function MyInstructions({ project, directory, coordinator, reload, firstRef }: RowProps) {
  const port = useDaemonPort();
  const [editing, edit] = useState(false);
  const { revision, projectInstructions, myInstructions } = directory;
  async function save(text: string) {
    try {
      await saveInstructions(port, project.id, { revision, projectInstructions, myInstructions: text });
    } catch (error) {
      reload();
      throw error;
    }
  }
  return (
    <SettingRow label="My instructions" description={preview(myInstructions, 'None yet')}>
      <Button ref={firstRef} variant="outline" size="xs" data-testid="my-instructions-edit" onClick={() => edit(true)}>
        Edit
      </Button>
      {editing && (
        <TextDialog
          title="My instructions"
          description={`How ${coordinator.name} should work with you. Only you can read this. Project instructions take priority.`}
          value={myInstructions}
          testId="my-instructions"
          save={save}
          close={() => edit(false)}
        />
      )}
    </SettingRow>
  );
}

/** Its instructions and delegation live on the worker it runs on, so they can't be changed from here. */
function KeptElsewhere({ project, coordinator, worker, firstRef }: RowProps & { worker: string }) {
  const openBot = useOpenBot();
  return (
    <SettingRow
      label="My instructions and delegation"
      testId="coordinator-elsewhere"
      description={`${coordinator.name} runs on ${worker} and reads these there. Switch to ${worker} to change them.`}
    >
      <Button
        ref={firstRef}
        variant="outline"
        size="xs"
        data-testid="coordinator-elsewhere-open"
        onClick={() => void openBot(project.id)}
      >
        Open {coordinator.name}
      </Button>
    </SettingRow>
  );
}

function memoryUse({ coordinator, origin }: RowProps, elsewhere?: string) {
  const kept = 'It’s kept on this Mac and read only in your private chats.';
  if (!elsewhere) return `What ${coordinator.name} keeps in mind about you in this project. ${kept}`;
  const here = workerLabel(origin.workerId);
  return `What bots keep in mind about you in this project’s chats on ${here}. ${coordinator.name} runs on ${elsewhere} and doesn’t read it. ${kept}`;
}

function Memory(props: RowProps & { elsewhere?: string }) {
  const { memoryKey, origin, elsewhere } = props;
  const [editing, edit] = useState(false);
  const [memory, setMemory] = useState(() => readMemory(memoryKey));
  if (isWorkspace(origin.workerId))
    return <SettingRow label="Memory" testId="project-memory-off" description="Never sent to a project worker." />;
  return (
    <SettingRow label="Memory" description={preview(memory, 'Nothing yet')}>
      <Button variant="outline" size="xs" data-testid="project-memory-edit" onClick={() => edit(true)}>
        Edit
      </Button>
      {editing && (
        <TextDialog
          title="Memory"
          description={memoryUse(props, elsewhere)}
          value={memory}
          maxBytes={TURN_CONTEXT_LIMITS.projectMemory}
          testId="project-memory"
          save={(text) => {
            writeMemory(memoryKey, text);
            setMemory(text.trim());
          }}
          close={() => edit(false)}
        />
      )}
    </SettingRow>
  );
}

function RunsOn({ origin, coordinator }: RowProps) {
  const choices = useWorkerChoices();
  const chosen = usePlacement((p) => p.coordinators[originKey(origin)]);
  const fallback = usePlacement(defaultWorkerOf);
  const pinned = useStartedLock(coordinatorSlot(origin), origin, coordinator.chatId);
  if (pinned)
    return (
      <SettingRow
        label="Runs on"
        description="Your chat started there and stays there."
        testId="placement-coordinator-row"
      >
        <span className="max-w-full truncate text-sm text-ink-secondary">{choiceLabel(choices, pinned.workerId)}</span>
      </SettingRow>
    );
  return (
    <SettingRow
      label="Runs on"
      description="You can change this until your first message."
      testId="placement-coordinator-row"
    >
      <WorkerPicker
        label="Runs on"
        testId="placement-coordinator"
        choices={choices}
        value={chosen}
        defaultWorker={fallback}
        onChange={(workerId) => setCoordinatorWorker(origin, workerId)}
      />
    </SettingRow>
  );
}

type Delegation = ProjectBot['delegation'];
const MODES: [Delegation, string][] = [
  ['ask', 'Ask first'],
  ['manual', 'Manual'],
];

function useDelegation({ origin, coordinator: { delegation } }: RowProps) {
  const port = useDaemonPort();
  const [saving, setSaving] = useState<Delegation>();
  const [error, setError] = useState('');
  async function choose(next: Delegation) {
    setSaving(next);
    setError('');
    try {
      const { changes } = await workerApi(origin.workerId);
      await changes.setDelegation(origin.projectId, { previous: delegation, next });
      await refreshBots(port, origin.projectId);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t change this.');
    }
    setSaving(undefined);
  }
  return { mode: saving ?? delegation, saving: !!saving, error, choose };
}

function HandingWork(props: RowProps) {
  const { name } = props.coordinator;
  const { mode, saving, error, choose } = useDelegation(props);
  return (
    <SettingRow
      label="Handing work to other bots"
      testId="delegation"
      description={
        <>
          {mode === 'ask'
            ? `${name} suggests work for your other bots. Nothing starts until you approve it.`
            : `${name} never suggests work for your other bots. You can still @mention them.`}
          {error && (
            <span role="alert" className="mt-1 block text-fail">
              {error}
            </span>
          )}
        </>
      }
    >
      <ToggleGroup
        type="single"
        aria-label="Handing work to other bots"
        variant="outline"
        size="sm"
        value={mode}
        disabled={saving}
        onValueChange={(next) => next && void choose(next as Delegation)}
      >
        {MODES.map(([value, label]) => (
          <ToggleGroupItem key={value} value={value} data-testid={`delegation-${value}`} className="flex-none px-3">
            {label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </SettingRow>
  );
}

/** The coordinator, and what only it has: your instructions, its memory, its worker and how it hands out work. */
export function CoordinatorSettings({ row, menu, ...props }: Props) {
  const { origin, handsOut, showGeneral } = props;
  const choices = useWorkerChoices();
  const runsOn = usePlacement((p) => coordinatorWorker(p, origin));
  const elsewhere = runsOn === origin.workerId ? undefined : choiceLabel(choices, runsOn);
  return (
    <div data-testid="coordinator-settings">
      <SettingGroup title="Coordinator">
        <SettingRow
          label={row.name}
          testId={`bot-row-${row.id}`}
          description={
            <>
              Follows the{' '}
              <Button
                variant="link"
                className="h-auto p-0 text-xs"
                data-testid="show-instructions"
                onClick={showGeneral}
              >
                project instructions
              </Button>
            </>
          }
        >
          <BotPlace row={row} />
          {menu}
        </SettingRow>
        {elsewhere ? <KeptElsewhere {...props} worker={elsewhere} /> : <MyInstructions {...props} />}
        <Memory key={props.memoryKey} {...props} elsewhere={elsewhere} />
        <RunsOn {...props} />
        {!elsewhere && handsOut && <HandingWork {...props} />}
      </SettingGroup>
    </div>
  );
}
