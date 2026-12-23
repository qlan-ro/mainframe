/** Which project on this worker stands for the one the draft came from, or how to add it when none does. */
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { inProjectWorkspace } from '@/lib/daemon/workspace';
import { useAddProject } from '../use-add-project';
import { useProjects } from '../use-projects';
import { CloneMissing } from './CloneMissing';
import { Actions, PathText } from './panel-parts';
import type { RunOnArrival, RunOnArrivalView } from './use-run-on-arrival';

interface Props {
  view: RunOnArrivalView;
  state: Extract<RunOnArrival, { kind: 'choose' }>;
  back: ReactNode;
}

function AddHere({ view, onClone }: { view: RunOnArrivalView; onClone: () => void }) {
  const { reloadProjects } = useProjects();
  const addProject = useAddProject(reloadProjects);
  async function addFolder() {
    const projectId = await addProject(view.handoff.origin.project?.name);
    if (projectId) view.confirmProject(projectId);
  }
  return (
    <>
      {/* A project worker doesn't let a member browse its folders. */}
      {!inProjectWorkspace() && (
        <Button size="sm" variant="outline" data-testid="run-on-add-folder" onClick={() => void addFolder()}>
          Add folder…
        </Button>
      )}
      <Button size="sm" variant="outline" data-testid="run-on-clone" onClick={onClone}>
        Clone…
      </Button>
    </>
  );
}

function explain({ view, state }: Props): string {
  const { origin } = view.handoff;
  if (state.missing) return `The project chosen before is no longer available on ${view.workerLabel}.`;
  if (state.projects.length === 0) return `${view.workerLabel} has no projects yet. Add ${origin.project?.name} there.`;
  return `Nothing is copied from ${origin.worker.label}.`;
}

export function ChooseRunOnProject(props: Props) {
  const { view, state, back } = props;
  const [picked, setPicked] = useState(state.preselect ?? '');
  const [cloning, setCloning] = useState(false);
  if (cloning) return <CloneMissing view={view} onClose={() => setCloning(false)} back={back} />;
  return (
    <>
      <p className="text-muted-foreground">{explain(props)} Your prompt stays here until you choose.</p>
      {state.projects.length > 0 && (
        <RadioGroup value={picked} onValueChange={setPicked} aria-label={`Projects on ${view.workerLabel}`}>
          {state.projects.map((p) => (
            <label key={p.id} className="flex min-w-0 items-center gap-2" data-testid={`run-on-project-${p.id}`}>
              <RadioGroupItem value={p.id} />
              <span className="min-w-0 truncate">{p.name}</span>
              <PathText path={p.path} />
            </label>
          ))}
        </RadioGroup>
      )}
      <Actions>
        {state.projects.length > 0 && (
          <Button
            size="sm"
            data-testid="run-on-confirm"
            disabled={picked === ''}
            onClick={() => view.confirmProject(picked)}
          >
            Use this project
          </Button>
        )}
        <AddHere view={view} onClone={() => setCloning(true)} />
        {back}
      </Actions>
    </>
  );
}
