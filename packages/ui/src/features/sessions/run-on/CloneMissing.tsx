/** Adds the origin's project to this worker by cloning its repository. */
import { FieldMessage } from '@/components/ui/field-feedback';
import { workerInSentence } from '@/lib/daemon/local-target';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import type { CloneProgress } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useProjects } from '../use-projects';
import { projectRemote, repositoryFolder, useCloneHere } from '../../session-moves/clone-project';
import { Actions } from './panel-parts';
import type { RunOnArrivalView } from './use-run-on-arrival';

const PHASE: Record<CloneProgress['phase'], string> = {
  connecting: 'Connecting to the repository…',
  receiving: 'Receiving files…',
  resolving: 'Unpacking…',
  checkingOut: 'Writing files…',
};

function Field(props: {
  label: string;
  testId: string;
  value: string;
  placeholder?: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{props.label}</Label>
      <Input
        id={id}
        data-testid={props.testId}
        value={props.value}
        placeholder={props.placeholder}
        disabled={props.disabled}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => props.onChange(e.target.value)}
      />
    </div>
  );
}

/** Filled in from the origin's own repository, until the person types something else. */
function useRepository({ handoff }: RunOnArrivalView) {
  const { worker, project } = handoff.origin;
  const projectId = project?.id;
  const [known, setKnown] = useState('');
  const [typed, setTyped] = useState<string>();
  useEffect(() => {
    if (!projectId) return;
    let live = true;
    projectRemote({ workerId: worker.id, projectId }).then(
      ({ remote }) => live && remote && setKnown(remote.url),
      (error: unknown) => console.warn('[run-on] could not read the origin’s repository', error),
    );
    return () => {
      live = false;
    };
  }, [worker.id, projectId]);
  return [typed ?? known, setTyped] as const;
}

export function CloneMissing({
  view,
  into,
  onClose,
  back,
}: {
  view: RunOnArrivalView;
  /** The project there that gets the code. Without it the clone becomes a project of its own. */
  into?: string;
  onClose: () => void;
  back: ReactNode;
}) {
  const name = view.handoff.origin.project?.name ?? '';
  const { reloadProjects } = useProjects();
  const [url, setUrl] = useRepository(view);
  const [typedFolder, setFolder] = useState<string>();
  const folder = typedFolder ?? `~/${repositoryFolder(name, url)}`;
  const { start, busy, progress, error, stop } = useCloneHere(async (projectId) => {
    await reloadProjects();
    view.confirmProject(projectId, !into);
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!busy) void start({ url: url.trim(), folder: folder.trim(), name, projectId: into });
  }
  return (
    <form data-testid="run-on-clone-form" className="flex w-full min-w-0 flex-col gap-3" onSubmit={submit}>
      <p className="text-muted-foreground">
        {view.workerLabel} clones the repository with its own Git sign-in. Your prompt stays here.
      </p>
      <Field
        label="Repository"
        testId="run-on-clone-url"
        value={url}
        placeholder="https://… or git@…"
        disabled={busy}
        onChange={setUrl}
      />
      <Field
        label={`Folder on ${workerInSentence(view.workerLabel)}`}
        testId="run-on-clone-folder"
        value={folder}
        disabled={busy}
        onChange={setFolder}
      />
      {progress && (
        <p role="status" className="text-muted-foreground">
          {PHASE[progress.phase]} {progress.percent != null && `${progress.percent}%`}
        </p>
      )}
      <FieldMessage error={error ?? undefined} />
      <Actions>
        <Button
          type="submit"
          data-testid="run-on-clone-start"
          busy={busy}
          disabledReason={
            !url.trim() ? 'Enter the repository first' : !folder.trim() ? 'Enter a folder first' : undefined
          }
        >
          {error ? 'Try again' : 'Clone'}
        </Button>
        <Button variant="outline" data-testid="run-on-clone-cancel" onClick={busy ? stop : onClose}>
          Cancel
        </Button>
        {!busy && back}
      </Actions>
    </form>
  );
}
