import { useState, type Ref } from 'react';
import { TURN_CONTEXT_LIMITS, type BotDirectory, type Project, type ProjectBot } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useDaemonPort } from '../../sessions/runtime/daemon-port-context';
import { SettingRow } from '../../settings/panes/shared/SettingRow';
import { SettingsSection } from '../../settings/panes/shared/SettingsSection';
import { refreshBots, saveInstructions } from '../bot-directory';
import { MacBotsLink } from '../placement/MacBotsLink';
import {
  coordinatorSlot,
  defaultWorkerOf,
  originKey,
  setCoordinatorWorker,
  usePlacement,
  type Origin,
} from '../placement/placement-store';
import { useStartedLock } from '../placement/use-started-lock';
import { choiceLabel, useWorkerChoices, WorkerPicker } from '../placement/WorkerSelect';
import { workerApi } from '../placement/worker-client';
import { readMemory, writeMemory } from '../PrivateMemory';
import { TextDialog } from './TextDialog';

interface Props {
  project: Project;
  directory: BotDirectory;
  coordinator: ProjectBot;
  origin: Origin;
  /** Where this person's memory for the project is kept. */
  memoryKey: string;
  reload: () => void;
  showGeneral: () => void;
  /** The group's first control, where the coordinator's own Edit leads. */
  firstRef: Ref<HTMLButtonElement>;
}

const preview = (text: string, empty: string) => (
  <span className="block truncate">{text.trim().split('\n', 1)[0] || empty}</span>
);

function MyInstructions({ project, directory, coordinator, reload, firstRef }: Props) {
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

function Memory({ memoryKey, coordinator }: Props) {
  const [editing, edit] = useState(false);
  const [memory, setMemory] = useState(() => readMemory(memoryKey));
  return (
    <SettingRow label="Memory" description={preview(memory, 'Nothing yet')}>
      <Button variant="outline" size="xs" data-testid="project-memory-edit" onClick={() => edit(true)}>
        Edit
      </Button>
      {editing && (
        <TextDialog
          title="Memory"
          description={`What ${coordinator.name} keeps in mind about you in this project. It stays on this Mac and is read only in your private chats.`}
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

function RunsOn({ origin, coordinator }: Props) {
  const choices = useWorkerChoices();
  const chosen = usePlacement((p) => p.coordinators[originKey(origin)]);
  const fallback = usePlacement(defaultWorkerOf);
  const pinned = useStartedLock(coordinatorSlot(origin), origin, coordinator.chatId);
  const description = pinned
    ? `Your chat started on ${choiceLabel(choices, pinned.workerId)} and stays there.`
    : 'You can change this until your first message.';
  return (
    <SettingRow label="Runs on" description={description} testId="placement-coordinator-row">
      <WorkerPicker
        label="Runs on"
        testId="placement-coordinator"
        choices={choices}
        value={pinned ? pinned.workerId : chosen}
        defaultWorker={fallback}
        disabled={!!pinned}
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

function useDelegation({ origin, coordinator: { delegation } }: Props) {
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

function HandingWork(props: Props) {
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

/** What only the coordinator has: your instructions, its memory, its worker and how it hands out work. */
export function CoordinatorSettings(props: Props) {
  const { coordinator, origin, project, showGeneral } = props;
  return (
    <SettingsSection
      title={`How ${coordinator.name} works with you`}
      testId="coordinator-settings"
      description={
        <>
          Only you see these. {coordinator.name} also follows the{' '}
          <Button variant="link" className="h-auto p-0 text-xs" data-testid="show-instructions" onClick={showGeneral}>
            project instructions
          </Button>
          .
        </>
      }
    >
      <div className="divide-y divide-border">
        <MyInstructions {...props} />
        <Memory key={props.memoryKey} {...props} />
        <RunsOn {...props} />
        <HandingWork {...props} />
        <MacBotsLink origin={origin} projectName={project.name} />
      </div>
    </SettingsSection>
  );
}
