import { Check, ChevronRight, Folder } from 'lucide-react';
import { FadeLabel } from '@/components/ui/fade-label';
import { SectionHeader } from '@/components/ui/section-header';
import { useNow } from '@/lib/use-now';
import { cn } from '@/lib/utils';
import { formatCompactTime } from '../../sessions/compact-time';
import { folderName, folderParent } from '../../projects/folder-name';
import { shortPath } from '@/lib/files/short-path';

export interface FolderItem {
  path: string;
  /** When a session last ran there. */
  usedAt?: string;
}

export interface FolderGroup {
  title?: string;
  items: FolderItem[];
}

interface Props {
  groups: readonly FolderGroup[];
  listId: string;
  /** The row the keys act on. */
  active?: string;
  picked: readonly string[];
  existing?: readonly string[];
  /** The rows come from different folders, so each says which. */
  located: boolean;
  home?: string;
  onActive: (path: string) => void;
  choose: (path: string) => void;
  open: (path: string) => void;
}

export const rowId = (listId: string, path: string) => `${listId}-${path}`;

export function FolderRows({ groups, listId, ...row }: Props) {
  return (
    <div role="listbox" id={listId} aria-label="Folders" aria-multiselectable>
      {groups.map(({ title, items }) => (
        <div role={title ? 'group' : 'presentation'} aria-label={title} key={title ?? ''} className="not-first:mt-3">
          {title && <SectionHeader>{title}</SectionHeader>}
          {items.map((item) => (
            <FolderRow key={item.path} item={item} listId={listId} {...row} />
          ))}
        </div>
      ))}
    </div>
  );
}

type RowProps = Omit<Props, 'groups'> & { item: FolderItem };

function FolderRow({ item, listId, active, picked, existing, located, home, onActive, choose, open }: RowProps) {
  const now = useNow();
  const { path, usedAt } = item;
  const isActive = path === active;
  const isPicked = picked.includes(path);
  const here = !!existing?.includes(path);
  return (
    <div
      role="option"
      id={rowId(listId, path)}
      aria-selected={isPicked}
      aria-disabled={here}
      data-testid={'directory-picker-row-' + path}
      className={cn(
        'flex h-7 cursor-default items-center gap-2 rounded-md px-2 text-sm',
        isPicked && 'bg-chrome-selected',
        isActive && !isPicked && 'bg-accent',
      )}
      // The field keeps the caret, so the keys go on working after a click.
      onMouseDown={(e) => e.preventDefault()}
      onMouseMove={() => !isActive && onActive(path)}
      onClick={() => choose(path)}
    >
      <Folder aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <FadeLabel className={cn('max-w-3/5 shrink-0', isPicked && 'font-medium', here && 'text-muted-foreground')}>
        {folderName(path)}
      </FadeLabel>
      <FadeLabel className="flex-1 text-meta text-muted-foreground">
        {located && shortPath(folderParent(path), home)}
      </FadeLabel>
      {here && <span className="shrink-0 text-meta text-muted-foreground">In this project</span>}
      {usedAt && (
        <span className="shrink-0 text-meta text-muted-foreground tabular-nums">
          {formatCompactTime(Date.parse(usedAt), now)}
        </span>
      )}
      {isPicked && <Check aria-hidden className="size-4 shrink-0" />}
      {!located && isActive && (
        <button
          type="button"
          tabIndex={-1}
          aria-label={'Open ' + folderName(path)}
          data-testid={'directory-picker-enter-' + path}
          className="-mr-1 flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-chrome-selected hover:text-foreground"
          onClick={(e) => {
            e.stopPropagation();
            open(path);
          }}
        >
          <ChevronRight aria-hidden className="size-4" />
        </button>
      )}
    </div>
  );
}
