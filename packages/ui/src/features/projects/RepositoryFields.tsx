import { useState } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { defaultCloneFolder, repositoryFolder } from '../session-moves/clone-project';
import { repositoryAddress } from './clone-address';
import { shortPath } from '@/lib/files/short-path';

/** The repository a new project is cloned from, and where its code goes. */
export function useRepository(projects: Project[]) {
  const [address, setAddress] = useState('');
  const [typed, setFolder] = useState<string>();
  const url = repositoryAddress(address);
  const name = url ? repositoryFolder('', url) : '';
  const folder = typed ?? (name && defaultCloneFolder(projects, name));
  return { address, setAddress, url, name, folder, choosing: typed !== undefined, setFolder };
}

interface Props {
  repository: ReturnType<typeof useRepository>;
  home?: string;
}

export function RepositoryFields({ repository, home }: Props) {
  const { address, setAddress, url, folder, choosing, setFolder } = repository;
  return (
    <div className="grid gap-2">
      <Label className="grid gap-2">
        Repository
        <Input
          autoFocus
          data-testid="project-clone-url"
          autoComplete="off"
          spellCheck={false}
          aria-label="Repository"
          placeholder="https://github.com/acme/shop"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          error={address && !url ? 'Use an HTTPS or Git SSH address, without a password in it.' : undefined}
        />
      </Label>
      {choosing && (
        <Label className="grid gap-2">
          Goes into
          <Input
            autoFocus
            data-testid="project-clone-folder"
            aria-label="Goes into"
            autoComplete="off"
            spellCheck={false}
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
          />
        </Label>
      )}
      {!choosing && folder && (
        <div className="flex items-center justify-between gap-2 text-sm">
          <FadeLabel className="text-muted-foreground">Goes into {shortPath(folder, home)}</FadeLabel>
          <Button
            data-testid="project-clone-change"
            type="button"
            variant="link"
            size="xs"
            className="px-0"
            onClick={() => setFolder(folder)}
          >
            Change…
          </Button>
        </div>
      )}
    </div>
  );
}
