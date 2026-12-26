import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Check, ChevronRight } from 'lucide-react';

interface RecentDirsProps {
  query: string;
  filter: (text: string) => void;
  navigate: (path: string) => void;
  paths: string[];
  picked?: string[];
  existing?: string[];
  onPick: (path: string) => void;
}

/** Splits an absolute (or ~-rooted) path into its basename and parent for display. */
function splitPath(path: string): { name: string; parent: string } {
  const segments = path.split('/').filter(Boolean);
  const name = segments.length > 0 ? segments[segments.length - 1]! : path;
  const parent = path.slice(0, path.length - name.length).replace(/\/+$/, '') || '/';
  return { name, parent };
}

export function RecentDirs({ query, filter, navigate, paths, picked, existing, onPick }: RecentDirsProps) {
  return (
    <div data-testid="directory-picker-recent" className="border-b pt-1 pb-1.5">
      <div className="flex items-center px-3 gap-1">
        <Input
          autoFocus
          data-testid="directory-picker-search"
          aria-label="Search folders"
          placeholder="Search folders"
          value={query}
          onChange={(e) => filter(e.target.value)}
        />
        <Button data-testid="directory-picker-browse" variant="ghost" onClick={() => navigate('~')}>
          Browse all folders…
        </Button>
      </div>
      <p className="px-3.5 py-1 text-xs font-medium text-muted-foreground">
        {query ? (paths.length ? 'Matching folders' : 'No matching folders.') : 'Recent folders and projects'}
      </p>
      {paths.map((path) => {
        const { name, parent } = splitPath(path);
        return (
          <div key={path} className="flex items-center pr-2">
            <button
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight') navigate(path);
              }}
              type="button"
              data-testid={`directory-picker-recent-${path}`}
              disabled={existing?.includes(path)}
              aria-pressed={picked?.includes(path)}
              onClick={() => onPick(path)}
              className="group flex flex-1 min-w-0 focus-visible:focus-line-inset items-center gap-1.5 px-3.5 py-1 text-left hover:bg-accent hover:text-accent-foreground"
            >
              {picked?.includes(path) && <Check />}
              {existing?.includes(path) && 'In this project'}
              <span className="max-w-64 truncate font-medium text-muted-foreground group-hover:text-accent-foreground">
                {name}
              </span>
              <span className="truncate font-mono text-xs text-muted-foreground/70">{parent}</span>
            </button>
            <Button
              size="icon"
              variant="ghost"
              aria-label={'Open ' + name}
              data-testid={'directory-picker-enter-' + path}
              onClick={() => navigate(path)}
            >
              <ChevronRight />
            </Button>
          </div>
        );
      })}
    </div>
  );
}
