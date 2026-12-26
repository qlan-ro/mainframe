import { StateRow } from '@/features/shared/StateRow';
import { FadeLabel } from '@/components/ui/fade-label';
import { useState } from 'react';
import { ChevronRight, ArrowUp, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { folderName } from '../../projects/folder-name';

interface Props {
  root: string;
  loading: boolean;
  paths: string[];
  picked: string[];
  existing?: string[];
  choose: (path: string) => void;
  navigate: (path: string) => void;
}

export function FolderList({ root, loading, paths, picked, existing, choose, navigate }: Props) {
  const [query, filter] = useState('');
  const parent = root.slice(0, root.lastIndexOf('/')) || '/';
  const matches = paths.filter((path) => folderName(path).toLowerCase().includes(query.toLowerCase()));
  return (
    <div
      className="px-3 py-1"
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' || root === '~' || root === '/') return;
        if (e.target instanceof HTMLInputElement && query) return;
        e.preventDefault();
        navigate(parent);
      }}
    >
      <div className="flex items-center gap-1">
        {root !== '~' && root !== '/' && (
          <Button
            variant="ghost"
            size="icon"
            aria-label="Up one folder"
            data-testid="directory-picker-up"
            onClick={() => navigate(parent)}
          >
            <ArrowUp />
          </Button>
        )}
        <Input
          autoFocus
          value={query}
          onChange={(e) => filter(e.target.value)}
          placeholder="Filter folders"
          aria-label="Filter folders"
          data-testid="directory-picker-filter"
        />
      </div>
      {matches.map((path) => (
        <div key={path} className="flex items-center gap-1">
          <Button
            variant="ghost"
            className="flex-1 min-w-0 justify-start"
            data-testid={'directory-picker-row-' + path}
            disabledReason={existing?.includes(path) ? 'It is already in this project' : undefined}
            aria-pressed={picked.includes(path)}
            onClick={() => choose(path)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') navigate(path);
            }}
          >
            {picked.includes(path) && <Check />}
            <FadeLabel>{folderName(path)}</FadeLabel>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            data-testid={'directory-picker-enter-' + path}
            aria-label={'Open ' + folderName(path)}
            onClick={() => navigate(path)}
          >
            <ChevronRight />
          </Button>
        </div>
      ))}
      {!loading && !matches.length && (
        <div data-testid="directory-picker-empty" className="px-2.5">
          <StateRow state="empty" message={query ? 'No folder has this in its name' : 'No folders here'} />
        </div>
      )}
    </div>
  );
}
