import { FieldMessage } from '@/components/ui/field-feedback';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { workerLabel } from './placement/worker-client';
import { Input } from '@/components/ui/input';
import type { Project } from '@qlan-ro/mainframe-types';
import { useProjectClone } from './use-project-clone';
import { defaultCloneFolder, repositoryFolder } from '../session-moves/clone-project';

import { repositoryAddress } from './clone-address';
interface Props {
  done: (id: string) => Promise<void>;
  cancel: () => void;
  initialName: string;
  workerId: string;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  projects: Project[];
}

export function CloneProject({ done, cancel, initialName, workerId, busy, setBusy, projects }: Props) {
  const [address, setAddress] = useState('');
  const [typed, setName] = useState<string>();
  const [destination, change] = useState<string>();
  const { start, progress, stop, error } = useProjectClone(workerId, setBusy, done);
  const url = repositoryAddress(address);
  const folder = url ? repositoryFolder('', url) : '';
  const name = typed ?? (initialName || folder);
  const path = destination ?? (folder ? defaultCloneFolder(projects, folder) : '');
  const ready = !!url && !!name.trim() && !!path.trim();
  return (
    <form
      className="grid min-w-0 gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !busy) void start({ url, folder: path.trim(), name: name.trim() });
      }}
    >
      <Label className="grid gap-1">
        Repository address
        <Input
          autoFocus
          data-testid="project-clone-url"
          autoComplete="off"
          disabled={busy}
          aria-label="Repository address"
          placeholder="https://github.com/acme/shop"
          help="An HTTPS or Git SSH address, without a password in it."
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          error={address && !url ? 'Use an HTTPS or Git SSH address, without a password in it.' : undefined}
        />
      </Label>
      <Label className="grid gap-1">
        Project name
        <Input
          data-testid="project-clone-name"
          aria-label="Project name"
          disabled={busy}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Label>
      <div className="grid gap-1 text-sm font-medium">
        Clone into folder on {workerLabel(workerId)}
        {destination !== undefined && (
          <Input
            autoFocus
            data-testid="project-clone-folder"
            aria-label="Clone into folder"
            disabled={busy}
            value={destination}
            onChange={(e) => change(e.target.value)}
          />
        )}
        {(progress || destination === undefined) && (
          <div className="flex items-center justify-between gap-2">
            <p role="status" className="text-sm text-muted-foreground wrap-anywhere">
              {progress
                ? `Cloning… ${progress.percent === null ? '' : progress.percent + '%'}`
                : destination === undefined
                  ? path
                  : ''}
            </p>
            {path && !busy && destination === undefined && (
              <Button
                data-testid="project-clone-change"
                type="button"
                variant="outline"
                size="xs"
                onClick={() => change(path)}
              >
                Change…
              </Button>
            )}
          </div>
        )}
      </div>
      <FieldMessage error={error} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" data-testid="project-clone-back" onClick={busy ? stop : cancel}>
          {busy ? 'Cancel clone' : 'Back'}
        </Button>
        <Button
          type="submit"
          data-testid="project-clone-start"
          disabledReason={ready ? undefined : 'Fill in the address, name and folder first'}
          busy={busy}
        >
          Clone
        </Button>
      </div>
    </form>
  );
}
