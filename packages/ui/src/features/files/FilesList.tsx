import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import type { WorkingChangeFile } from '@/features/review/use-working-changes';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { lastSegment } from './file-tree-utils';
import { dirOf, useFileSearch } from './use-file-search';

export function FileStatus({ status }: { status: WorkingChangeFile['status'] }) {
  if (!status) return null;
  return (
    <span aria-label={status} className="shrink-0 rounded-sm bg-muted px-1 font-mono text-xs font-medium">
      {status[0]!.toUpperCase()}
    </span>
  );
}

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
              size="sm"
              key={file.path}
              title={file.path}
              data-testid={`files-change-${file.path}`}
              className="h-7 w-full justify-start gap-1.5 px-1.5 text-small font-normal aria-current:bg-chrome-selected"
              aria-current={file.path === active}
              onClick={() => emitSurfaceIntent({ type: 'open-diff', path: file.path })}
            >
              <FileStatus status={file.status} />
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

export function SearchFiles({ port, projectId, chatId, draftFolder, query }: SearchProps) {
  const { loading, failed, results } = useFileSearch(port, projectId, chatId, draftFolder, query, 1);
  if (loading || !results.length)
    return (
      <p role="status" className="px-3 py-1 text-xs text-muted-foreground">
        {loading ? 'Searching…' : failed ? 'Couldn’t search files.' : 'No files found.'}
      </p>
    );
  return (
    <div className="min-h-0 overflow-auto px-1.5">
      {results.map(({ path, name }) => (
        <Button
          key={path}
          variant="ghost"
          size="sm"
          title={path}
          data-testid={`files-match-${path}`}
          className="h-7 w-full justify-start gap-1.5 px-1.5 text-small font-normal"
          onClick={() => emitSurfaceIntent({ type: 'open-file', path, resolved: true })}
        >
          <FadeLabel>{name}</FadeLabel>
          <FadeLabel className="max-w-1/2 text-xs text-muted-foreground">{dirOf(path)}</FadeLabel>
        </Button>
      ))}
    </div>
  );
}
