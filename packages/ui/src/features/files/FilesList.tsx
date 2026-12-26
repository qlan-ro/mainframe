import { ChangeBadge } from '@/features/shared/ChangeBadge';
import { StateRow } from '@/features/shared/StateRow';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import type { WorkingChangeFile } from '@/features/review/use-working-changes';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { lastSegment } from './file-tree-utils';
import { dirOf, useFileSearch, useListNavigation } from './use-file-search';

interface ChangedFilesProps {
  files: WorkingChangeFile[];
  active: string | null;
  /** The name of the folder they are in, which heads the files at its top. */
  rootName: string;
}

export function ChangedFiles({ files, active, rootName }: ChangedFilesProps) {
  const groups = new Map<string, WorkingChangeFile[]>();
  for (const file of files) {
    const dir = dirOf(file.path);
    const group = groups.get(dir) ?? [];
    group.push(file);
    groups.set(dir, group);
  }
  return (
    <div data-testid="files-changes" className="min-h-0 overflow-auto px-1.5">
      {[...groups].map(([dir, entries]) => (
        <section key={dir}>
          <FadeLabel className="block px-1.5 py-2 text-xs font-medium text-muted-foreground">
            {dir === '.' ? rootName : dir}
          </FadeLabel>
          {entries.map((file) => (
            <Button
              variant="ghost"
              key={file.path}
              data-testid={`files-change-${file.path}`}
              className="h-7 w-full justify-start gap-1.5 px-1.5 text-small font-normal aria-current:bg-chrome-selected"
              aria-current={file.path === active}
              onClick={() => emitSurfaceIntent({ type: 'open-diff', path: file.path })}
            >
              {file.status && <ChangeBadge status={file.status} aria-label={file.status} />}
              <FadeLabel className="flex-1 text-left">{lastSegment(file.path)}</FadeLabel>
              {!!file.additions && <span className="font-mono text-xs text-success">+{file.additions}</span>}
              {!!file.deletions && <span className="font-mono text-xs text-red">−{file.deletions}</span>}
            </Button>
          ))}
        </section>
      ))}
    </div>
  );
}

interface SearchProps {
  port: number;
  projectId: string;
  chatId?: string;
  draftFolder?: string;
  query: string;
}

const openMatch = (path: string) => emitSurfaceIntent({ type: 'open-file', path, resolved: true });

/** The files with the query in their name, and which one Enter in the field opens. */
export function useFindFile({ port, projectId, chatId, draftFolder, query }: SearchProps) {
  const search = useFileSearch(port, projectId, chatId, draftFolder, query, 1);
  const results = search.loading ? [] : search.results;
  const navigation = useListNavigation(results.length, (index) => openMatch(results[index]!.path), query);
  return { ...search, ...navigation };
}

export function SearchFiles({ find }: { find: ReturnType<typeof useFindFile> }) {
  const { loading, failed, results, retry, activeIndex, rowRefs } = find;
  if (loading || !results.length)
    return (
      <div className="px-3">
        {loading ? (
          <StateRow state="loading" onRetry={retry} testId="files-search-retry" message="Searching…" />
        ) : failed ? (
          <StateRow
            state="failed"
            message="Couldn’t search the files"
            reason="The worker didn’t answer"
            onRetry={retry}
            testId="files-search-retry"
          />
        ) : (
          <StateRow state="empty" message="No file has this in its name" />
        )}
      </div>
    );
  return (
    <div className="min-h-0 overflow-auto px-1.5">
      {results.map(({ path, name }, index) => (
        <Button
          key={path}
          ref={(row) => {
            rowRefs.current[index] = row;
          }}
          data-active={index === activeIndex}
          variant="ghost"
          data-testid={`files-match-${path}`}
          className="h-7 w-full justify-start gap-1.5 px-1.5 text-small font-normal data-[active=true]:bg-chrome-selected"
          onClick={() => openMatch(path)}
        >
          <FadeLabel>{name}</FadeLabel>
          <FadeLabel className="max-w-1/2 text-xs text-muted-foreground">{dirOf(path)}</FadeLabel>
        </Button>
      ))}
    </div>
  );
}
