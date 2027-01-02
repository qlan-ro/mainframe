/**
 * ReviewFileTree — the changed files, each folder once above its own.
 *
 * Badge and meter are per-file facts the daemon only reports for some change
 * scopes, so each is omitted when absent rather than defaulted: a "modified"
 * badge on a file nobody classified, or a flat meter on a file nobody counted,
 * both state something the payload never said.
 */
import type { ReactNode } from 'react';
import { RowBlocks } from '@/features/shared/RowBlocks';
import { SectionHeader } from '@/components/ui/section-header';
import { StateRow } from '@/features/shared/StateRow';
import { ChangeBadge } from '@/features/shared/ChangeBadge';
import { FadeLabel } from '@/components/ui/fade-label';
import { cn } from '@/lib/utils';
import type { WorkingChangeFile } from './use-working-changes';

interface ReviewFileTreeProps {
  files: WorkingChangeFile[];
  selectedFile: string | null;
  onSelectFile: (path: string) => void;
  viewedFiles?: Set<string>;
  loading?: boolean;
  /** Why the changes could not be read. */
  failure?: string;
  /** There is no branch to compare until the rebase in progress is finished. */
  comparisonWaits?: boolean;
  onRetry: () => void;
  /** Stays in view under the list. */
  footer?: ReactNode;
}

/** GitHub-style 5-square +/- proportion meter. */
function StatMeter({ path, additions, deletions }: { path: string; additions: number; deletions: number }) {
  const total = additions + deletions || 1;
  const addFrac = additions / total;
  const delFrac = (additions + deletions) / total;
  return (
    <span data-testid={`review-file-stat-${path}`} className="inline-flex shrink-0 items-center gap-[2px]">
      {Array.from({ length: 5 }, (_, i) => {
        const frac = (i + 1) / 5;
        const color =
          frac <= addFrac ? 'bg-success' : frac <= delFrac + 0.0001 && addFrac < frac ? 'bg-destructive' : 'bg-accent';
        return <span key={i} className={`size-[9px] rounded-[2px] ${color}`} />;
      })}
    </span>
  );
}

/** What the list says while it has no files to show. */
function NoFiles({
  loading,
  failure,
  comparisonWaits,
  onRetry,
}: Pick<ReviewFileTreeProps, 'loading' | 'failure' | 'comparisonWaits' | 'onRetry'>) {
  if (failure !== undefined) {
    return (
      <div data-testid="review-load-error">
        <StateRow
          state="failed"
          wrap
          message="Couldn’t load the changes"
          reason={failure}
          onRetry={onRetry}
          testId="review-load-retry"
        />
      </div>
    );
  }
  if (loading)
    return <StateRow state="loading" onRetry={onRetry} testId="review-load-retry" message="Loading changes…" />;
  return (
    <div data-testid="review-file-tree-empty" className="text-meta text-muted-foreground">
      {comparisonWaits ? (
        'A rebase is in progress. The branch’s changes show here once it is finished.'
      ) : (
        <StateRow state="empty" message="No changes to review" />
      )}
    </div>
  );
}

interface FileRowProps {
  file: WorkingChangeFile;
  selected: boolean;
  viewed: boolean;
  onSelect: (path: string) => void;
}

function FileRow({ file, selected, viewed, onSelect }: FileRowProps) {
  const { path, status, additions, deletions } = file;
  return (
    <button
      type="button"
      data-testid={`review-file-row-${path}`}
      aria-current={selected || undefined}
      onClick={() => onSelect(path)}
      className={cn(
        'flex h-7 w-full items-center gap-2 rounded-md px-2 text-left',
        selected ? 'bg-chrome-selected' : 'hover:bg-accent',
        viewed && !selected && 'opacity-55',
      )}
    >
      {status && <ChangeBadge data-testid={`review-file-status-${path}`} status={status} />}
      <FadeLabel
        tooltip={path}
        className={cn(
          'flex-1 font-mono text-xs text-foreground',
          selected ? 'font-semibold' : 'font-medium',
          viewed && 'line-through',
        )}
      >
        {baseName(path)}
      </FadeLabel>
      {additions !== undefined && deletions !== undefined && (
        <StatMeter path={path} additions={additions} deletions={deletions} />
      )}
    </button>
  );
}

export const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
export const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** The file at the top of the list. */
export const firstListed = (files: WorkingChangeFile[]) => files.find(({ path }) => !path.includes('/')) ?? files[0];

/** Each folder once, in the order its first file comes, after the files that are in none. */
function byFolder(files: WorkingChangeFile[]): (string | WorkingChangeFile)[] {
  const folders = new Map<string, WorkingChangeFile[]>([['', []]]);
  for (const file of files) {
    const folder = folderOf(file.path);
    const group = folders.get(folder) ?? [];
    group.push(file);
    folders.set(folder, group);
  }
  return [...folders].flatMap(([folder, group]) => (folder ? [folder, ...group] : group));
}

export function ReviewFileTree({
  files,
  selectedFile,
  onSelectFile,
  viewedFiles,
  loading,
  failure,
  comparisonWaits,
  onRetry,
  footer,
}: ReviewFileTreeProps) {
  return (
    <div className="flex h-full flex-col">
      <SectionHeader className="shrink-0 px-3.5 pt-3 text-foreground">Changed files</SectionHeader>
      {files.length === 0 && !footer ? (
        <div className="px-3.5 py-1">
          <NoFiles loading={loading} failure={failure} comparisonWaits={comparisonWaits} onRetry={onRetry} />
        </div>
      ) : (
        <div data-row-viewport className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
          <RowBlocks
            rows={byFolder(files)}
            rowSpacing={(file) => (typeof file === 'string' ? 8 : 7)}
            renderRow={(file) =>
              typeof file === 'string' ? (
                <FadeLabel
                  key={'folder:' + file}
                  fadeStart
                  data-testid={`review-folder-${file}`}
                  className="px-2 pt-3 pb-1 text-xs text-muted-foreground"
                >
                  {file}
                </FadeLabel>
              ) : (
                <FileRow
                  key={'file:' + file.path}
                  file={file}
                  selected={selectedFile === file.path}
                  viewed={viewedFiles?.has(file.path) ?? false}
                  onSelect={onSelectFile}
                />
              )
            }
          />
        </div>
      )}
      {footer}
    </div>
  );
}
