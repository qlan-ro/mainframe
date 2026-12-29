import { ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { cn } from '@/lib/utils';
import { baseName, folderOf } from './ReviewFileTree';
import type { ReviewFiles } from './use-review-files';

export type FileGroup = 'moved' | 'generated';
type Groups = Pick<ReviewFiles, FileGroup>;

const NOTHING_CHANGED = 'Nothing in them changed';
const titleOf = (group: FileGroup, count: number) => `${count} ${group} ${count === 1 ? 'file' : 'files'}`;
const subtitleOf = (group: FileGroup, { moved, generated }: Groups) => {
  if (group === 'generated') return generated.map(({ path }) => baseName(path)).join(', ');
  return moved.length === 1 ? 'Nothing in it changed' : NOTHING_CHANGED;
};

interface ReviewFileGroupsProps extends Groups {
  selected: FileGroup | null;
  onSelect: (group: FileGroup) => void;
}

/** The files that need no reading, one row for each kind, at the end of the list. */
export function ReviewFileGroups({ selected, onSelect, ...groups }: ReviewFileGroupsProps) {
  const shown = (['moved', 'generated'] as const).filter((group) => groups[group].length > 0);
  if (!shown.length) return null;
  return (
    <div className="flex shrink-0 flex-col gap-0.5 border-t border-border p-1.5">
      {shown.map((group) => (
        <button
          key={group}
          type="button"
          data-testid={`review-group-${group}`}
          aria-current={selected === group || undefined}
          onClick={() => onSelect(group)}
          className={cn(
            'flex w-full flex-col items-start gap-0.5 rounded-md px-2 py-1.5 text-left focus-visible:focus-line-inset',
            selected === group ? 'bg-chrome-selected' : 'hover:bg-accent',
          )}
        >
          <span className="text-small font-semibold text-foreground">{titleOf(group, groups[group].length)}</span>
          <FadeLabel className="max-w-full text-xs text-muted-foreground">{subtitleOf(group, groups)}</FadeLabel>
        </button>
      ))}
    </div>
  );
}

const ROW = 'flex h-8 w-full items-center gap-6 border-b border-border px-3.5 font-mono text-xs';
const folderName = (path: string) => folderOf(path) || './';

interface ReviewGroupPaneProps extends Groups {
  group: FileGroup;
  onOpenFile: (path: string) => void;
}

/** The files of one group, in place of a diff. */
export function ReviewGroupPane({ group, moved, generated, onOpenFile }: ReviewGroupPaneProps) {
  const count = group === 'moved' ? moved.length : generated.length;
  return (
    <div data-testid="review-group-files" className="flex h-full flex-col">
      <div className="flex h-10 shrink-0 items-center gap-2.5 border-b bg-card px-3.5">
        <h3 className="text-small font-semibold text-foreground">{titleOf(group, count)}</h3>
        <span className="truncate text-small text-muted-foreground">
          {group === 'moved' ? subtitleOf(group, { moved, generated }) : 'Written by a tool'}
        </span>
      </div>
      <ul className="min-h-0 flex-1 overflow-auto">
        {group === 'moved'
          ? moved.map(({ path, oldPath }) => (
              <li key={path} className={ROW}>
                <FadeLabel className="w-1/4 min-w-24 shrink-0 text-foreground">{baseName(path)}</FadeLabel>
                <FadeLabel className="text-muted-foreground" tooltip={`${oldPath} → ${path}`}>
                  {baseName(oldPath) === baseName(path) ? folderName(oldPath) : oldPath} → {folderName(path)}
                </FadeLabel>
              </li>
            ))
          : generated.map(({ path, additions, deletions }) => (
              <li key={path}>
                <Button
                  variant="ghost"
                  data-testid={`review-generated-${path}`}
                  className={`${ROW} justify-start rounded-none border-x-0 border-t-0 font-normal`}
                  onClick={() => onOpenFile(path)}
                >
                  <FadeLabel className="text-foreground">{baseName(path)}</FadeLabel>
                  <FadeLabel className="flex-1 text-left text-muted-foreground">{folderOf(path)}</FadeLabel>
                  {additions !== undefined && deletions !== undefined && (
                    <span className="flex shrink-0 gap-2">
                      <span className="text-mf-diff-add-text">+{additions}</span>
                      <span className="text-mf-diff-del-text">−{deletions}</span>
                    </span>
                  )}
                  <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden />
                </Button>
              </li>
            ))}
      </ul>
    </div>
  );
}
