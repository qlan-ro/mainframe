import { useState } from 'react';
import { ChevronRight, ArrowUp, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { folderName } from '../../projects/folder-name';

interface Props {
  root: string;
  paths: string[];
  picked: string[];
  existing?: string[];
  choose: (path: string) => void;
  navigate: (path: string) => void;
}

export function FolderList({ root, paths, picked, existing, choose, navigate }: Props) {
  const [query, filter] = useState('');
  const parent = root.slice(0, root.lastIndexOf('/')) || '/';
  const matches = paths.filter((path) => folderName(path).toLowerCase().includes(query.toLowerCase()));
  return (
    <div className="px-3 py-1">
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
            disabled={existing?.includes(path)}
            aria-pressed={picked.includes(path)}
            onClick={() => choose(path)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') navigate(path);
            }}
          >
            {picked.includes(path) && <Check />}
            <span className="truncate">{folderName(path)}</span>
            {existing?.includes(path) && 'In this project'}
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
      {!matches.length && <p className="text-sm text-muted-foreground">No matching folders.</p>}
    </div>
  );
}
