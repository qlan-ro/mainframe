import { FieldMessage } from '@/components/ui/field-feedback';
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
import { cloudConfigured } from '@/features/cloud/account';
import { JoinProject } from '@/features/cloud/JoinProject';
import { useDirectoryPicker } from '@/features/files/use-directory-picker';
import { useCreateProject } from './use-create-project';
import { useFolderSuggestions } from '../files/directory-picker/use-folder-suggestions';
import { WorkerSelect, useWorkerChoices } from './placement/WorkerSelect';

import { FadeLabel } from '@/components/ui/fade-label';
import { folderName } from './folder-name';

interface FoldersProps {
  workerId: string;
  clone: () => void;
  folders: string[];
  change: (paths: string[]) => void;
  disabled: boolean;
}

function FolderLinks({ folders, change, disabled, clone, workerId }: FoldersProps) {
  const pick = useDirectoryPicker((s) => s.pickDirectory);
  async function add() {
    const path = await pick({
      mode: 'directory',
      workerId,
      scope: 'create',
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

type FormProps = ReturnType<typeof useCreateProject> & { close: () => void; join: () => void };

type ActionsProps = Pick<FormProps, 'busy' | 'close' | 'join'> & { ready: boolean };

function FormActions({ ready, busy, close, join }: ActionsProps) {
  return (
    <DialogFooter>
      {cloudConfigured() && (
        <Button
          type="button"
          variant="outline"
          className="sm:mr-auto"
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
      <Button
        data-testid="project-create"
        type="submit"
        busy={busy}
        disabledReason={ready ? undefined : 'Give the project a name first'}
      >
        Create
      </Button>
    </DialogFooter>
  );
}

function ProjectForm({ create, busy, error, close, join, done, workerId, chooseWorker, setBusy }: FormProps) {
  const [cloning, clone] = useState(false);
  const [name, setName] = useState('');
  const [folders, setFolders] = useState<string[]>([]);
  const choices = useWorkerChoices();
  const [index, highlight] = useState(-1);
  const query = !folders.length && !cloning ? name.trim() : '';
  const suggestions = useFolderSuggestions(workerId, query);
  const { projects } = suggestions;
  const matches = query ? suggestions.matches.slice(0, 5) : [];
  function switchWorker(id?: string) {
    if (!id || workerId === id) return;
    setFolders([]);
    highlight(-1);
    chooseWorker(id);
  }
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
  if (cloning)
    return (
      <CloneProject
        workerId={workerId}
        projects={projects}
        busy={busy}
        setBusy={setBusy}
        initialName={name}
        cancel={() => clone(false)}
        done={done}
      />
    );
  function submit(event: FormEvent) {
    event.preventDefault();
    void create(name.trim(), folders);
  }
  return (
    <form className="grid min-w-0 gap-4" onSubmit={submit}>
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
      {choices.length > 1 && (
        <WorkerSelect
          label="Runs on"
          choices={choices}
          testId="project-worker"
          value={workerId}
          onChange={switchWorker}
          disabled={busy}
        />
      )}
      <FolderLinks workerId={workerId} clone={() => clone(true)} folders={folders} change={link} disabled={busy} />
      <div className="wrap-anywhere text-sm text-muted-foreground">
        {folders[0]
          ? 'Sessions start in ' + folderName(folders[0]) + '.'
          : 'Sessions start in a new folder in ~/Mainframe/Projects.'}
      </div>
      <FieldMessage error={error} />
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
        className="sm:max-w-md overflow-y-auto max-h-[85vh]"
        showCloseButton={false}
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
