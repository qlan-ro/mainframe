import { StateRow } from '@/features/shared/StateRow';
import { useEffect, useState } from 'react';
import { ArrowLeftIcon, FileIcon, FolderIcon, SearchIcon } from 'lucide-react';
import { type FileTreeEntry, getFileTree, searchFiles } from '@/lib/api/files';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { FadeLabel } from '@/components/ui/fade-label';
import { errorMessage } from './draft-files';

interface WorkerFileBrowserProps {
  projectId: string;
  chatId?: string;
  chosen: string[];
  onToggle: (path: string) => void;
}

const ROW = 'flex min-h-7 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-muted';

function parentDir(dir: string): string {
  const idx = dir.lastIndexOf('/');
  return idx <= 0 ? '.' : dir.slice(0, idx);
}

interface EntriesProps extends Pick<WorkerFileBrowserProps, 'chosen' | 'onToggle'> {
  entries: FileTreeEntry[];
  /** Search finds files in any folder, so each says where it is. */
  searching: boolean;
  onOpenDir: (path: string) => void;
}

function Entries({ entries, searching, chosen, onOpenDir, onToggle }: EntriesProps) {
  return (
    <ul>
      {entries.map(({ type, name, path }) => (
        <li key={path}>
          {type === 'directory' ? (
            <button
              type="button"
              data-testid={`artifact-library-capture-dir-${path}`}
              onClick={() => onOpenDir(path)}
              className={`${ROW} focus-visible:focus-line-inset`}
            >
              <FolderIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <FadeLabel>{name}</FadeLabel>
            </button>
          ) : (
            <label className={`${ROW} cursor-pointer`}>
              <Checkbox
                data-testid={`artifact-library-capture-file-${path}`}
                checked={chosen.includes(path)}
                onCheckedChange={() => onToggle(path)}
              />
              <FileIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <FadeLabel className="flex-1">{searching ? path : name}</FadeLabel>
            </label>
          )}
        </li>
      ))}
    </ul>
  );
}

function useFiles(projectId: string, chatId: string | undefined, dir: string, query: string) {
  const [entries, setEntries] = useState<FileTreeEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const request = query
      ? searchFiles(0, projectId, query, chatId, { limit: 40 }).then((results) =>
          results.map((r): FileTreeEntry => ({ name: r.name, path: r.path, type: 'file' })),
        )
      : getFileTree(0, projectId, dir, chatId);
    const settle = (items: FileTreeEntry[], message: string | null) => {
      if (cancelled) return;
      setEntries(items);
      setError(message);
      setLoading(false);
    };
    request.then(
      (items) => settle(items, null),
      (err: unknown) => settle([], errorMessage(err, 'The worker didn’t answer.')),
    );
    return () => {
      cancelled = true;
    };
  }, [projectId, chatId, dir, query, attempt]);
  return { entries, loading, error, retry: () => setAttempt((n) => n + 1) };
}

export function WorkerFileBrowser({ projectId, chatId, chosen, onToggle }: WorkerFileBrowserProps) {
  const [dir, setDir] = useState('.');
  const [search, setSearch] = useState('');
  const query = search.trim();
  const { entries, loading, error, retry } = useFiles(projectId, chatId, dir, query);
  return (
    <div className="flex min-h-48 flex-1 flex-col gap-2">
      <InputGroup className="h-8 shrink-0">
        <InputGroupAddon>
          <SearchIcon className="size-3.5" aria-hidden />
        </InputGroupAddon>
        <InputGroupInput
          type="search"
          data-testid="artifact-library-capture-search"
          aria-label="Search files"
          placeholder="Search files…"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => event.key === 'Enter' && event.preventDefault()}
        />
      </InputGroup>
      {!query && dir !== '.' && (
        <div className="flex shrink-0 items-center gap-1 text-sm text-muted-foreground">
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label="Back to the folder above"
            data-testid="artifact-library-capture-up"
            onClick={() => setDir(parentDir(dir))}
          >
            <ArrowLeftIcon />
          </Button>
          <FadeLabel>{dir}</FadeLabel>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto">
        {loading ? (
          <StateRow
            state="loading"
            message="Loading files…"
            onRetry={retry}
            testId="artifact-library-capture-files-retry"
          />
        ) : error ? (
          <StateRow
            state="failed"
            message="Couldn’t load the files"
            reason={error}
            onRetry={retry}
            testId="artifact-library-capture-files-retry"
          />
        ) : entries.length === 0 ? (
          <StateRow state="empty" message={query ? 'No files match' : 'This folder is empty'} />
        ) : (
          <div className="-mx-2">
            <Entries entries={entries} searching={!!query} chosen={chosen} onOpenDir={setDir} onToggle={onToggle} />
          </div>
        )}
      </div>
    </div>
  );
}
