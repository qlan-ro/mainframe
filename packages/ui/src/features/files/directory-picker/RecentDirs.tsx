import { StateRow } from '@/features/shared/StateRow';
import { SectionHeader } from '@/components/ui/section-header';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { Input } from '@/components/ui/input';
import { Check, ChevronRight } from 'lucide-react';
import { folderName, folderParent } from '../../projects/folder-name';

interface RecentDirsProps {
  query: string;
  filter: (text: string) => void;
  navigate: (path: string) => void;
  paths: string[];
  /** More may still match. */
  loading?: boolean;
  picked?: string[];
  existing?: string[];
  onPick: (path: string) => void;
}

export function RecentDirs({ query, filter, navigate, paths, loading, picked, existing, onPick }: RecentDirsProps) {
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
        !loading && (
          <div className="px-3.5">
            <StateRow state="empty" message="No folder has this in its name" />
          </div>
        )
      )}
      {paths.map((path) => {
        const name = folderName(path);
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
              <FadeLabel fadeStart className="font-mono text-xs text-muted-foreground/70">
                {folderParent(path)}
              </FadeLabel>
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
      {loading && (
        <div className="px-3.5">
          <StateRow state="loading" message="Loading folders…" />
        </div>
      )}
    </div>
  );
}
