/** Which project on this worker stands for the one the draft came from, or how to add it when none does. */
import { FadeLabel } from '@/components/ui/fade-label';
import { workerInSentence } from '@/lib/daemon/local-target';
import { useState, type ReactNode } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useDirectoryPicker } from '@/features/files/use-directory-picker';
import { setProjectFolders } from '@/lib/api/projects';
import { mfToast } from '@/lib/toast';
import { useDaemonPort } from '../runtime/daemon-port-context';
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

/** A folder becomes a project of its own, or the code of the one that has none. */
function useAddFolder(view: RunOnArrivalView, empty: Project | undefined) {
  const port = useDaemonPort();
  const { reloadProjects } = useProjects();
  const addProject = useAddProject(reloadProjects);
  const pickDirectory = useDirectoryPicker((s) => s.pickDirectory);
  async function fill({ id }: Project) {
    const path = await pickDirectory({ mode: 'directory' });
    if (path == null) return;
    await setProjectFolders(port, id, [path], []);
    await reloadProjects();
    view.confirmProject(id);
  }
  return async () => {
    if (empty)
      return fill(empty).catch((error: unknown) =>
        mfToast.error('Couldn’t add the folder', { description: error instanceof Error ? error.message : undefined }),
      );
    const projectId = await addProject(view.handoff.origin.project?.name);
    if (projectId) view.confirmProject(projectId, true);
  };
}

function explain({ view, state }: Props): string {
  const { origin } = view.handoff;
  if (state.missing)
    return `The project chosen before is no longer available on ${workerInSentence(view.workerLabel)}.`;
  if (state.empty || state.projects.length === 0) return 'Clone its repository, or add a folder that has it.';
  return `Nothing is copied from ${workerInSentence(origin.worker.label)}.`;
}

export function ChooseRunOnProject(props: Props) {
  const { view, state, back } = props;
  const { empty } = state;
  const projects = empty ? [] : state.projects;
  const addFolder = useAddFolder(view, empty);
  const [picked, setPicked] = useState(state.preselect ?? '');
  const [cloning, setCloning] = useState(false);
  if (cloning) return <CloneMissing view={view} into={empty?.id} onClose={() => setCloning(false)} back={back} />;
  return (
    <>
      <p className="text-muted-foreground">{explain(props)}</p>
      {projects.length > 0 && (
        <RadioGroup
          value={picked}
          onValueChange={setPicked}
          aria-label={`Projects on ${workerInSentence(view.workerLabel)}`}
        >
          {projects.map((p) => (
            <label key={p.id} className="flex min-w-0 items-center gap-2" data-testid={`run-on-project-${p.id}`}>
              <RadioGroupItem value={p.id} />
              <FadeLabel>{p.name}</FadeLabel>
              <PathText path={p.path} />
            </label>
          ))}
        </RadioGroup>
      )}
      <Actions>
        {projects.length > 0 && (
          <Button
            data-testid="run-on-confirm"
            disabledReason={picked === '' ? 'Choose a project first' : undefined}
            onClick={() => view.confirmProject(picked)}
          >
            Use this project
          </Button>
        )}
        <Button
          variant={projects.length > 0 ? 'outline' : 'default'}
          data-testid="run-on-clone"
          onClick={() => setCloning(true)}
        >
          Clone…
        </Button>
        <Button variant="outline" data-testid="run-on-add-folder" onClick={() => void addFolder()}>
          Add folder…
        </Button>
        {back}
      </Actions>
    </>
  );
}
