import { CloneProject } from './CloneProject';
import { useState, type FormEvent } from 'react';
import { FolderPlus, X } from 'lucide-react';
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
import { useRecentDirectories } from '@/store/recent-directories';
import { useProjectsStore } from '@/store/projects';
import { reloadProjects } from '@/store/projects';
import { FadeLabel } from '@/components/ui/fade-label';
import { useOpenBot } from './bot-directory';
import { folderName } from './folder-name';
import { preferredWorker, setCoordinatorWorker, usePlacement, type Origin } from './placement/placement-store';
import { explainMissing } from './placement/worker-client';

interface FoldersProps {
  clone: () => void;
  folders: string[];
  change: (paths: string[]) => void;
  disabled: boolean;
}

function FolderLinks({ folders, change, disabled, clone }: FoldersProps) {
  const pick = useDirectoryPicker((s) => s.pickDirectory);
  async function add() {
    const path = await pick({
      mode: 'directory',
      existing: folders,
      onMultiple: (added) => void change([...(folders ?? []), ...added]),
    });
    if (path && !folders.includes(path)) change([...folders, path]);
  }
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium mr-auto">Project folders</span>
        {!folders.length && (
          <Button variant="ghost" type="button" data-testid="project-clone" disabled={disabled} onClick={clone}>
            Clone…
          </Button>
        )}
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
        <div className="group flex items-center gap-2" key={path}>
          <FadeLabel className="max-w-40 text-sm">{folderName(path)}</FadeLabel>
          <FadeLabel className="flex-1 text-sm text-muted-foreground" title={path}>
            {path}
          </FadeLabel>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            data-testid={`project-folder-remove-${index}`}
            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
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
      await done(project.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t create project.');
      setBusy(false);
    }
  }
  async function done(id: string) {
    startCoordinatorHere({ workerId: daemon, projectId: id });
    if (daemon !== getActiveDaemon().id) return;
    await reloadProjects(port);
    if (daemon !== getActiveDaemon().id) return;
    close();
    await openHome(id);
  }
  return { create, busy, error, done };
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

function ProjectForm({ create, busy, error, close, join, done }: FormProps) {
  const [cloning, clone] = useState(false);
  const [name, setName] = useState('');
  const [folders, setFolders] = useState<string[]>([]);
  const worker = getActiveDaemon();
  const recent = useRecentDirectories((s) => (worker.kind === 'local' ? s.paths : s.workers[worker.id]));
  const projects = useProjectsStore((s) => s.projects);
  const [index, highlight] = useState(-1);
  const matches =
    name.trim() && !folders.length
      ? [...new Set([...(recent ?? []), ...projects.map((p) => p.path)])]
          .filter((path) => path && folderName(path).toLowerCase().includes(name.trim().toLowerCase()))
          .slice(0, 5)
      : [];
  function choose(path: string) {
    setName(folderName(path));
    setFolders([path]);
    highlight(-1);
  }
  function link(paths: string[]) {
    const added = paths.find((path) => !folders.includes(path));
    if (added) setName((typed) => (typed.trim() ? typed : folderName(added)));
    setFolders(paths);
  }
  if (cloning) return <CloneProject initialName={name} cancel={() => clone(false)} done={done} />;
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
          onChange={(e) => {
            setName(e.target.value);
            highlight(-1);
          }}
          onKeyDown={(e) => {
            if (!matches.length || e.nativeEvent.isComposing) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              highlight(Math.max(-1, Math.min(matches.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1))));
            }
            if (e.key === 'Enter' && matches[index]) {
              e.preventDefault();
              choose(matches[index]);
            }
          }}
          disabled={busy}
        />
      </Label>
      {matches.map((path, i) => {
        const used = projects.find((p) => p.path === path);
        return (
          <Button
            key={path}
            variant="ghost"
            type="button"
            disabled={busy}
            data-testid={'project-match-' + i}
            aria-current={index === i}
            className="min-w-0 justify-start aria-current:bg-muted"
            onClick={() => choose(path)}
          >
            <FadeLabel>{folderName(path)}</FadeLabel>
            <FadeLabel className="text-muted-foreground">{used ? 'In ' + used.name : path}</FadeLabel>
          </Button>
        );
      })}
      <FolderLinks clone={() => clone(true)} folders={folders} change={link} disabled={busy} />
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        {folders[0]
          ? 'Sessions start in ' + folderName(folders[0]) + '.'
          : 'Sessions start in a new folder in ~/Mainframe/Projects.'}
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
