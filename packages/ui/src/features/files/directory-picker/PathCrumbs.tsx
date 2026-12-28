import { Fragment } from 'react';
import { ChevronRight } from 'lucide-react';
import { folderName } from '../../projects/folder-name';

interface Crumb {
  name: string;
  path: string;
}

/** The folders on the way to `path`, from the home folder when it is in there. */
export function crumbsOf(path: string, home?: string): Crumb[] {
  const full = home ? path.replace(/^~(?=\/|$)/, home) : path;
  const inHome = !!home && (full === home || full.startsWith(home + '/'));
  const root = inHome ? home : full.startsWith('~') ? '~' : '';
  const names = full.slice(root.length).split('/').filter(Boolean);
  const first = { name: root ? folderName(root) : '/', path: root || '/' };
  return [first, ...names.map((name, i) => ({ name, path: [root, ...names.slice(0, i + 1)].join('/') }))];
}

/** Where the open folder is. Each folder above it opens with a click. */
export function PathCrumbs({ path, home, open }: { path: string; home?: string; open: (path: string) => void }) {
  const crumbs = crumbsOf(path, home);
  return (
    <nav
      aria-label="Open folder"
      data-testid="directory-picker-crumbs"
      className="flex flex-wrap items-center gap-x-1 px-2 pt-2 text-sm"
    >
      {crumbs.map((crumb, i) => (
        <Fragment key={crumb.path}>
          {i > 0 && <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />}
          {i === crumbs.length - 1 ? (
            <span aria-current="location" className="px-1.5 py-0.5 font-medium wrap-anywhere">
              {crumb.name}
            </span>
          ) : (
            <button
              type="button"
              data-testid={'directory-picker-crumb-' + crumb.path}
              className="rounded px-1.5 py-0.5 text-left wrap-anywhere text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:focus-line-inset"
              onClick={() => open(crumb.path)}
            >
              {crumb.name}
            </button>
          )}
        </Fragment>
      ))}
    </nav>
  );
}
