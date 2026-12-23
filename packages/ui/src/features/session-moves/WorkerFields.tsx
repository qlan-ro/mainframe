/** Which project and provider a chat continues with on a worker. The hand-off and take-over dialogs share it. */
import type { ReactNode } from 'react';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { DestinationOptions } from './use-destinations';
import type { MoveChoice } from './use-move-dialog';

/** The project option that adds the project instead of choosing one. */
const CLONE = 'clone';

export type Picked = { project?: string; adapter?: string };

interface Defaults {
  /** The project's name, for adding it where it is missing. */
  name: string;
  project?: string;
  adapter?: string;
}

/** The choice as it stands, with what is already known filled in; undefined while something is missing. */
export function workerChoice(options: DestinationOptions | undefined, picked: Picked, defaults: Defaults) {
  if (!options) return { project: undefined, adapter: undefined, choice: undefined };
  const { projects, adapters, bound } = options;
  const listed = [defaults.project, bound].find((id) => projects.some((p) => p.id === id));
  const project = picked.project ?? listed ?? (projects.length ? undefined : CLONE);
  const adapter = picked.adapter ?? adapters.find((a) => a.id === defaults.adapter)?.id;
  const choice: MoveChoice | undefined =
    project && adapter
      ? { adapterId: adapter, ...(project === CLONE ? { clone: defaults.name } : { projectId: project }) }
      : undefined;
  return { project, adapter, choice };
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
  placeholder: string;
  disabled?: boolean;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <Select value={props.value ?? ''} onValueChange={props.onChange} disabled={props.disabled}>
      <SelectTrigger id={props.id} data-testid={props.id} className="w-full min-w-0">
        <SelectValue placeholder={props.placeholder} />
      </SelectTrigger>
      <SelectContent>{props.children}</SelectContent>
    </Select>
  );
}

const CloneNote = ({ worker }: { worker: string }) => (
  <p className="text-xs text-muted-foreground">
    Mainframe clones the repository there first, with the Git sign-in on {worker}.
  </p>
);

interface WorkerFieldsProps {
  worker: string;
  name: string;
  options?: DestinationOptions;
  project?: string;
  adapter?: string;
  disabled?: boolean;
  onPick: (picked: Picked) => void;
}

export function WorkerFields({ worker, name, options, project, adapter, disabled, onPick }: WorkerFieldsProps) {
  const none = options?.adapters.length === 0;
  const loading = `Connecting to ${worker}…`;
  return (
    <>
      <Field id="hand-off-project" label={`Project on ${worker}`}>
        <Picker
          id="hand-off-project"
          value={project}
          placeholder={options ? 'Choose a project' : loading}
          disabled={disabled || !options}
          onChange={(value) => onPick({ project: value })}
        >
          {options?.projects.map((p) => (
            <SelectItem key={p.id} value={p.id} data-testid={`hand-off-project-${p.id}`}>
              <span className="truncate">{p.name}</span>
              <span className="truncate font-mono text-muted-foreground">{p.path}</span>
            </SelectItem>
          ))}
          <SelectItem value={CLONE} data-testid="hand-off-project-clone">
            <span className="truncate">Clone {name} there</span>
          </SelectItem>
        </Picker>
        {project === CLONE && <CloneNote worker={worker} />}
      </Field>
      <Field id="hand-off-provider" label="Provider">
        <Picker
          id="hand-off-provider"
          value={adapter}
          placeholder={none ? 'No provider installed' : options ? 'Choose a provider' : loading}
          disabled={disabled || !options?.adapters.length}
          onChange={(value) => onPick({ adapter: value })}
        >
          {options?.adapters.map((a) => (
            <SelectItem key={a.id} value={a.id} data-testid={`hand-off-provider-${a.id}`}>
              <span className="truncate">{a.name}</span>
            </SelectItem>
          ))}
        </Picker>
        <p className="text-xs text-muted-foreground">
          {none
            ? `Install Claude Code or Codex on ${worker} first.`
            : `Replies use the account signed in on ${worker}.`}
        </p>
      </Field>
    </>
  );
}
