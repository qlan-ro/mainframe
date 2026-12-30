import type { ReactNode } from 'react';
import { FolderGit2, FolderPlus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { useDirectoryPicker } from '@/features/files/use-directory-picker';
import { cn } from '@/lib/utils';
import { folderName, folderParent } from './folder-name';
import { shortPath } from '@/lib/files/short-path';

interface Props {
  workerId: string;
  home?: string;
  /** Whether the repository field is open. */
  cloning: boolean;
  toggleClone: () => void;
  folders: string[];
  change: (paths: string[]) => void;
  disabled: boolean;
  children?: ReactNode;
}

export function ProjectFolderList({
  workerId,
  home,
  cloning,
  toggleClone,
  folders,
  change,
  disabled,
  children,
}: Props) {
  const pick = useDirectoryPicker((s) => s.pickDirectory);
  async function add() {
    const path = await pick({
      mode: 'directory',
      workerId,
      scope: 'create',
      existing: folders,
      onMultiple: (added) => void change([...folders, ...added]),
    });
    if (path && !folders.includes(path)) change([...folders, path]);
  }
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium mr-auto">Project folders</span>
        {!folders.length && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid="project-clone"
            aria-expanded={cloning}
            className={cn(cloning && 'bg-accent')}
            disabled={disabled}
            onClick={toggleClone}
          >
            <FolderGit2 /> Clone…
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
          <FadeLabel className="flex-1 text-sm text-muted-foreground" tooltip={path}>
            {shortPath(folderParent(path), home)}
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
      {children}
    </div>
  );
}
