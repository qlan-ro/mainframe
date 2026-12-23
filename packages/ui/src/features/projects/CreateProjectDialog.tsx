import { useState, type FormEvent } from 'react';
import { Brain, FolderPlus, X } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Failure } from './settings/Failure';
import { cloudConfigured } from '@/features/cloud/account';
import { JoinProject } from '@/features/cloud/JoinProject';
import { useDirectoryPicker } from '@/features/files/use-directory-picker';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { createNamedProject } from '@/lib/api/projects';
import { useCreationWorker } from './use-creation-worker';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';
import { reloadProjects } from '@/store/projects';
import { FadeLabel } from '@/components/ui/fade-label';
import { useOpenBot } from './bot-directory';
import { folderName } from './folder-name';
import { preferredWorker, setCoordinatorWorker, usePlacement, type Origin } from './placement/placement-store';
import { explainMissing } from './placement/worker-client';

interface FoldersProps {
  folders: string[];
  change: (paths: string[]) => void;
  disabled: boolean;
}

function FolderLinks({ folders, change, disabled }: FoldersProps) {
  const pick = useDirectoryPicker((s) => s.pickDirectory);
  async function add() {
    const path = await pick({ mode: 'directory' });
    if (path && !folders.includes(path)) change([...folders, path]);
  }
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">Project folders</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          data-testid="project-folder-add"
          disabled={disabled}
          onClick={() => void add()}
        >
          <FolderPlus /> Add folder
        </Button>
      </div>
      {folders.map((path, index) => (
        <div className="flex items-center gap-2" key={path}>
          <FadeLabel className="flex-1 text-sm text-muted-foreground" title={path}>
            {path}
          </FadeLabel>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            data-testid={`project-folder-remove-${index}`}
            aria-label={`Detach ${path}`}
            disabled={disabled}
            onClick={() => change(folders.filter((f) => f !== path))}
          >
            <X />
          </Button>
        </div>
      ))}
    </div>
  );
}

/** The coordinator starts where the person made the project. A shared project worker never holds a private one. */
function startCoordinatorHere(place: Origin) {
  if (isWorkspace(place.workerId) || preferredWorker(usePlacement.getState(), place) === place.workerId) return;
  setCoordinatorWorker(place, place.workerId);
}

function useCreateProject(close: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const daemon = useCreationWorker(close);
  const port = useDaemonPort();
  const openHome = useOpenBot();
  async function create(name: string, folders: string[]) {
    if (!name || busy) return;
    setBusy(true);
    try {
      const project = await createNamedProject(port, name, folders).catch((e: unknown) =>
        explainMissing(getActiveDaemon().label, e),
      );
      startCoordinatorHere({ workerId: daemon, projectId: project.id });
      if (daemon !== getActiveDaemon().id) return;
      await reloadProjects(port);
      if (daemon !== getActiveDaemon().id) return;
      close();
      await openHome(project.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t create project.');
      setBusy(false);
    }
  }
  return { create, busy, error };
}

type FormProps = ReturnType<typeof useCreateProject> & { close: () => void; join: () => void };

type ActionsProps = Pick<FormProps, 'busy' | 'close' | 'join'> & { ready: boolean };

function FormActions({ ready, busy, close, join }: ActionsProps) {
  return (
    <DialogFooter>
      {cloudConfigured() && (
        <Button
          type="button"
          variant="link"
          className="px-0 sm:mr-auto"
          data-testid="project-join-link"
          disabled={busy}
          onClick={join}
        >
          Join with a link…
        </Button>
      )}
      <Button type="button" data-testid="project-cancel" variant="outline" disabled={busy} onClick={close}>
        Cancel
      </Button>
      <Button data-testid="project-create" type="submit" disabled={!ready || busy}>
        {busy ? 'Creating…' : 'Create'}
      </Button>
    </DialogFooter>
  );
}

function ProjectForm({ create, busy, error, close, join }: FormProps) {
  const [name, setName] = useState('');
  const [folders, setFolders] = useState<string[]>([]);
  function link(paths: string[]) {
    const added = paths.find((path) => !folders.includes(path));
    if (added) setName((typed) => (typed.trim() ? typed : folderName(added)));
    setFolders(paths);
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    void create(name.trim(), folders);
  }
  return (
    <form className="grid gap-4" onSubmit={submit}>
      <Label className="grid gap-2">
        Project name
        <Input
          autoFocus
          data-testid="project-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={busy}
        />
      </Label>
      <FolderLinks folders={folders} change={link} disabled={busy} />
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Brain className="size-4" />
        Atlas will coordinate this project.
      </div>
      <Failure>{error}</Failure>
      <FormActions ready={!!name.trim()} busy={busy} close={close} join={join} />
    </form>
  );
}

export function CreateProjectDialog({ close }: { close: () => void }) {
  const project = useCreateProject(close);
  const [joining, setJoining] = useState(false);
  if (joining) return <JoinProject close={close} />;
  return (
    <Dialog open onOpenChange={(open) => !open && !project.busy && close()}>
      <DialogContent
        className="sm:max-w-md"
        showCloseButton={!project.busy}
        onEscapeKeyDown={(event) => {
          // The folder picker opening on top takes a moment to claim the key.
          if (useDirectoryPicker.getState().pending) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>Create project</DialogTitle>
          <DialogDescription>
            Type a name, or add a folder to use its name. You can connect more folders later.
          </DialogDescription>
        </DialogHeader>
        <ProjectForm {...project} close={close} join={() => setJoining(true)} />
      </DialogContent>
    </Dialog>
  );
}
