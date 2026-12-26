import { Check } from 'lucide-react';

interface RecentDirsProps {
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

export function RecentDirs({ paths, picked, existing, onPick }: RecentDirsProps) {
  if (paths.length === 0) return null;

  return (
    <div data-testid="directory-picker-recent" className="border-b pt-1 pb-1.5">
      <p className="px-3.5 py-1 text-xs font-semibold tracking-wide text-muted-foreground/70 uppercase">
        Recent folders and projects
      </p>
      {paths.map((path) => {
        const { name, parent } = splitPath(path);
        return (
          <button
            key={path}
            type="button"
            data-testid={`directory-picker-recent-${path}`}
            disabled={existing?.includes(path)}
            aria-pressed={picked?.includes(path)}
            onClick={() => onPick(path)}
            className="group flex w-full items-center gap-1.5 px-3.5 py-1 text-left hover:bg-accent hover:text-accent-foreground"
          >
            {picked?.includes(path) && <Check />}
            {existing?.includes(path) && 'In this project'}
            <span className="shrink-0 truncate font-medium text-muted-foreground group-hover:text-accent-foreground">
              {name}
            </span>
            <span className="truncate font-mono text-xs text-muted-foreground/70">{parent}</span>
          </button>
        );
      })}
    </div>
  );
}
