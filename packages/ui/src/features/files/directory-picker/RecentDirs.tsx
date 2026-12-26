import { StateRow } from '@/features/shared/StateRow';
import { SectionHeader } from '@/components/ui/section-header';
import { FadeLabel } from '@/components/ui/fade-label';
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
      {paths.length > 0 ? (
        <SectionHeader className="px-3.5">{query ? 'Matching folders' : 'Recent folders and projects'}</SectionHeader>
      ) : (
        <div className="px-3.5">
          <StateRow state="empty" message="No folder has this in its name" />
        </div>
      )}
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
              <FadeLabel className="max-w-64 shrink-0 font-medium text-muted-foreground group-hover:text-accent-foreground">
                {name}
              </FadeLabel>
              <FadeLabel className="font-mono text-xs text-muted-foreground">{parent}</FadeLabel>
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
