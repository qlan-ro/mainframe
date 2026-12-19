import { useEffect, useState } from 'react';
import { FolderPlus, Sparkles, X } from 'lucide-react';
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
import { useDirectoryPicker } from '@/features/files/use-directory-picker';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { createNamedProject } from '@/lib/api/projects';
import { getActiveDaemon, subscribeActiveDaemon } from '@/lib/daemon/active-daemon';
import { reloadProjects } from '@/store/projects';
import { useOpenBot } from './bot-directory';

interface FoldersProps {
  folders: string[];
  change: (paths: string[]) => void;
  disabled: boolean;
}

export function FolderLinks({ folders, change, disabled }: FoldersProps) {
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
          <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground" title={path}>
            {path}
          </span>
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

export function CreateProjectDialog({ close }: { close: () => void }) {
  const [name, setName] = useState('');
  const [folders, setFolders] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [daemon] = useState(() => getActiveDaemon().id);
  const port = useDaemonPort();
  const openHome = useOpenBot();
  useEffect(
    () =>
      subscribeActiveDaemon((target) => {
        if (target.id !== daemon) close();
      }),
    [daemon, close],
  );
  async function submit() {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const project = await createNamedProject(port, name.trim(), folders);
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
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v && !busy) close();
      }}
    >
      <DialogContent className="sm:max-w-md" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>Add project</DialogTitle>
          <DialogDescription>Start with a name. You can connect folders now or later.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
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
          <FolderLinks folders={folders} change={setFolders} disabled={busy} />
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Sparkles className="size-4" />
            Atlas will coordinate this project.
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" data-testid="project-cancel" variant="secondary" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button data-testid="project-create" type="submit" disabled={!name.trim() || busy}>
              {busy ? 'Creating…' : 'Create'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
