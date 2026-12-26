import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useProjectsStore } from '@/store/projects';
import { defaultCloneFolder, repositoryFolder, useCloneHere } from '../session-moves/clone-project';

import { repositoryAddress } from './clone-address';
interface Props {
  done: (id: string) => Promise<void>;
  cancel: () => void;
  initialName: string;
}

export function CloneProject({ done, cancel, initialName }: Props) {
  const [address, setAddress] = useState('');
  const [typed, setName] = useState<string>();
  const projects = useProjectsStore((s) => s.projects);
  const { start, busy, progress, stop, error } = useCloneHere(done);
  const url = repositoryAddress(address);
  const folder = url ? repositoryFolder('', url) : '';
  const name = typed ?? (initialName || folder);
  const path = folder ? defaultCloneFolder(projects, folder) : '';
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (url && name.trim() && !busy) void start({ url, folder: path, name: name.trim() });
      }}
    >
      <Input
        autoFocus
        data-testid="project-clone-url"
        autoComplete="off"
        disabled={busy}
        aria-label="Repository address"
        placeholder="Repository address"
        value={address}
        onChange={(e) => setAddress(e.target.value)}
        error={address && !url ? 'Use an HTTPS or Git SSH address without credentials.' : undefined}
      />
      <Input
        data-testid="project-clone-name"
        aria-label="Project name"
        disabled={busy}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <p role="status" className="text-sm text-muted-foreground wrap-anywhere">
        {progress ? `Cloning… ${progress.percent === null ? '' : progress.percent + '%'}` : path}
      </p>
      {error && (
        <p role="alert" className="text-sm text-fail">
          Couldn’t clone the repository. Check the address and this worker’s Git access.
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" data-testid="project-clone-back" onClick={busy ? stop : cancel}>
          {busy ? 'Cancel clone' : 'Back'}
        </Button>
        <Button type="submit" data-testid="project-clone-start" disabled={!url || !name.trim()} busy={busy}>
          Clone
        </Button>
      </div>
    </form>
  );
}
