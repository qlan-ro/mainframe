/** Which project and provider a chat continues with on a worker. The hand-off and take-over dialogs share it. */
import { workerInSentence } from '@/lib/daemon/local-target';
import type { ReactNode } from 'react';
import type { CloneProgress } from '@qlan-ro/mainframe-types';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { FadeLabel } from '@/components/ui/fade-label';
import { StateRow } from '@/features/shared/StateRow';
import { pathEnd } from '../sessions/run-on/panel-parts';
import { defaultCloneFolder } from './clone-project';
import type { DestinationOptions } from './use-destinations';
import { lacksCode, type Landing, type MoveChoice } from './landing';

/** The project option that adds the project instead of choosing one. */
const CLONE = 'clone';

export type Picked = { project?: string; adapter?: string; folder?: string };

interface Defaults {
  /** The project's name, for adding it where it is missing. */
  name: string;
  /** The folder name it gets there. */
  folder: string;
  project?: string;
  adapter?: string;
}

/** The choice as it stands, with what is already known filled in; undefined while something is missing. */
export function workerChoice(options: DestinationOptions | undefined, picked: Picked, defaults: Defaults) {
  if (!options) return {};
  const { projects, adapters, bound } = options;
  const listed = [defaults.project, bound].find((id) => projects.some((p) => p.id === id));
  const project = picked.project ?? listed ?? (projects.length ? undefined : CLONE);
  const adapter = picked.adapter ?? adapters.find((a) => a.id === defaults.adapter)?.id;
  const folder = picked.folder ?? defaultCloneFolder(projects, defaults.folder);
  const empty = projects.find((p) => p.id === project && lacksCode(p));
  const clones = !!empty || project === CLONE;
  const landing: Landing | undefined = clones
    ? { clone: defaults.name, folder: folder.trim(), into: empty?.id }
    : project
      ? { projectId: project }
      : undefined;
  const choice: MoveChoice | undefined =
    landing && adapter && (!clones || folder.trim()) ? { adapterId: adapter, ...landing } : undefined;
  const missing = choice ? undefined : missingPart({ landing, clones, adapters });
  return { project, adapter, folder: clones ? folder : undefined, empty: empty?.name, choice, missing };
}

/** Without a provider there, the line under the fields says to install one. */
function missingPart(part: { landing?: Landing; clones: boolean; adapters: DestinationOptions['adapters'] }) {
  if (!part.landing) return 'Choose a project first';
  if (part.clones && 'folder' in part.landing && !part.landing.folder) return 'Enter a folder first';
  return part.adapters.length ? 'Choose a provider first' : undefined;
}

export function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

function Picker(props: {
  id: string;
  value?: string;
  /** Stands for the chosen option, where the list says more about it. */
  shown?: string;
  placeholder: string;
  disabled?: boolean;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <Select value={props.value ?? ''} onValueChange={props.onChange} disabled={props.disabled}>
      <SelectTrigger id={props.id} data-testid={props.id} className="w-full min-w-0">
        <SelectValue placeholder={props.placeholder}>{props.shown}</SelectValue>
      </SelectTrigger>
      <SelectContent position="popper" className="w-(--radix-select-trigger-width)">
        {props.children}
      </SelectContent>
    </Select>
  );
}

const connecting = (worker: string) => `Connecting to ${workerInSentence(worker)}…`;

const CLONING: Record<CloneProgress['phase'], string> = {
  connecting: 'Connecting to the repository…',
  receiving: 'Downloading the repository…',
  resolving: 'Unpacking the repository…',
  checkingOut: 'Writing the files…',
};

/** Where the clone goes, then how far it is. */
function CloneFolder(props: WorkerFieldsProps & { folder: string }) {
  const { worker, folder, empty, disabled, onPick, cloning } = props;
  return (
    <Field id="hand-off-folder" label={`Folder on ${workerInSentence(worker)}`}>
      <Input
        id="hand-off-folder"
        data-testid="hand-off-folder"
        value={folder}
        disabled={disabled}
        spellCheck={false}
        autoComplete="off"
        className="font-mono"
        aria-describedby="hand-off-folder-note"
        onChange={(event) => onPick({ folder: event.target.value })}
      />
      <p id="hand-off-folder-note" role="status" className="text-xs text-muted-foreground tabular-nums">
        {cloning
          ? `${CLONING[cloning.phase]}${cloning.percent === null ? '' : ` ${Math.round(cloning.percent)}%`}`
          : `${empty ? `${empty} has no code on ${workerInSentence(worker)} yet. ` : ''}Mainframe clones the repository there first, with the Git sign-in on ${workerInSentence(worker)}.`}
      </p>
    </Field>
  );
}

/** In place of the fields while the worker can't be read. */
export function WorkerFailed({ text, retry }: { text: string; retry: () => void }) {
  return (
    <StateRow state="failed" message="Couldn’t connect" reason={text} onRetry={retry} testId="hand-off-reconnect" />
  );
}

interface WorkerFieldsProps {
  worker: string;
  name: string;
  options?: DestinationOptions;
  project?: string;
  adapter?: string;
  /** Where the clone goes, when there is one. */
  folder?: string;
  /** The chosen project, when it has no code there yet and the clone fills it. */
  empty?: string;
  cloning?: CloneProgress;
  disabled?: boolean;
  onPick: (picked: Picked) => void;
}

function ProjectField({ name, options, project, empty, disabled, worker, onPick }: WorkerFieldsProps) {
  const chosen = options?.projects.find((p) => p.id === project);
  return (
    <Field id="hand-off-project" label="Project">
      <Picker
        id="hand-off-project"
        value={project}
        shown={chosen?.name}
        placeholder={options ? 'Choose a project' : connecting(worker)}
        disabled={disabled || !options}
        onChange={(value) => onPick({ project: value })}
      >
        {options?.projects.map((p) => (
          <SelectItem
            key={p.id}
            value={p.id}
            data-testid={`hand-off-project-${p.id}`}
            className="*:[span]:last:min-w-0"
          >
            <FadeLabel className="max-w-full shrink-0">{p.name}</FadeLabel>
            <FadeLabel tooltip={p.path} className="font-mono text-muted-foreground">
              {pathEnd(p.path)}
            </FadeLabel>
          </SelectItem>
        ))}
        {!empty && (
          <SelectItem value={CLONE} data-testid="hand-off-project-clone">
            <FadeLabel>Clone {name} there</FadeLabel>
          </SelectItem>
        )}
      </Picker>
    </Field>
  );
}

function ProviderField({ options, adapter, disabled, worker, onPick }: WorkerFieldsProps) {
  const none = options?.adapters.length === 0;
  return (
    <Field id="hand-off-provider" label="Provider">
      <Picker
        id="hand-off-provider"
        value={adapter}
        placeholder={none ? 'No provider installed' : options ? 'Choose a provider' : connecting(worker)}
        disabled={disabled || !options?.adapters.length}
        onChange={(value) => onPick({ adapter: value })}
      >
        {options?.adapters.map((a) => (
          <SelectItem key={a.id} value={a.id} data-testid={`hand-off-provider-${a.id}`}>
            <FadeLabel>{a.name}</FadeLabel>
          </SelectItem>
        ))}
      </Picker>
    </Field>
  );
}

export function WorkerFields(props: WorkerFieldsProps) {
  const { worker, options, folder } = props;
  const there = workerInSentence(worker);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <ProjectField {...props} />
        <ProviderField {...props} />
      </div>
      <p className="text-xs text-muted-foreground">
        {options?.adapters.length === 0
          ? `Install Claude Code or Codex on ${there} first.`
          : `Replies use the account signed in on ${there}.`}
      </p>
      {folder !== undefined && <CloneFolder {...props} folder={folder} />}
    </div>
  );
}
