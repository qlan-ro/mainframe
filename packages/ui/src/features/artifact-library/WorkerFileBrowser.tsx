import { useEffect, useState } from 'react';
import { ArrowLeftIcon, FileIcon, FolderIcon, PlusIcon, SearchIcon } from 'lucide-react';
import { type FileTreeEntry, getFileTree, searchFiles } from '@/lib/api/files';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from './draft-files';

interface WorkerFileBrowserProps {
  projectId: string;
  chatId?: string;
  selectedPaths: string[];
  onTogglePath: (path: string) => void;
  onAddManualPath: (path: string) => void;
}

function parentDir(dir: string): string {
  if (!dir || dir === '.') return '.';
  const idx = dir.lastIndexOf('/');
  return idx <= 0 ? '.' : dir.slice(0, idx);
}

function FileEntriesList({
  entries,
  selectedPaths,
  onOpenDir,
  onTogglePath,
}: {
  entries: FileTreeEntry[];
  selectedPaths: string[];
  onOpenDir: (path: string) => void;
  onTogglePath: (path: string) => void;
}) {
  return (
    <ul className="flex flex-col gap-0.5">
      {entries.map((entry) =>
        entry.type === 'directory' ? (
          <li key={entry.path}>
            <button
              type="button"
              data-testid={`artifact-library-capture-dir-${entry.path}`}
              onClick={() => onOpenDir(entry.path)}
              className="flex w-full min-w-0 items-center gap-2 rounded px-2 py-1 text-left text-xs text-foreground hover:bg-muted focus-visible:focus-line-inset"
            >
              <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="truncate">{entry.name}</span>
            </button>
          </li>
        ) : (
          <li key={entry.path}>
            <label className="flex w-full min-w-0 cursor-pointer items-center gap-2 rounded px-2 py-1 text-xs hover:bg-muted">
              <Checkbox
                data-testid={`artifact-library-capture-file-${entry.path}`}
                checked={selectedPaths.includes(entry.path)}
                onCheckedChange={() => onTogglePath(entry.path)}
              />
              <FileIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span className="min-w-0 flex-1 truncate font-mono text-foreground">{entry.path}</span>
            </label>
          </li>
        ),
      )}
    </ul>
  );
}

export function WorkerFileBrowser({
  projectId,
  chatId,
  selectedPaths,
  onTogglePath,
  onAddManualPath,
}: WorkerFileBrowserProps) {
  const [dir, setDir] = useState('.');
  const [query, setQuery] = useState('');
  const [manualPath, setManualPath] = useState('');
  const [entries, setEntries] = useState<FileTreeEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const trimmed = query.trim();
    const request = trimmed
      ? searchFiles(0, projectId, trimmed, chatId, 40).then((results) =>
          results.map((r): FileTreeEntry => ({ name: r.name, path: r.path, type: 'file' })),
        )
      : getFileTree(0, projectId, dir, chatId);

    request
      .then((items) => {
        if (cancelled) return;
        setEntries(items);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(errorMessage(err, 'Could not list worker files.'));
        setEntries([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [projectId, chatId, dir, query]);

  const handleQueryChange = (value: string) => {
    setLoading(true);
    setQuery(value);
  };

  const handleDirChange = (nextDir: string) => {
    setLoading(true);
    setDir(nextDir);
  };

  const submitManualPath = () => {
    const clean = manualPath.trim().replace(/^\/+/, '');
    if (!clean) return;
    onAddManualPath(clean);
    setManualPath('');
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <InputGroup className="h-8 min-w-44 flex-1">
          <InputGroupAddon>
            <SearchIcon className="size-3.5" aria-hidden />
          </InputGroupAddon>
          <InputGroupInput
            data-testid="artifact-library-capture-search"
            aria-label="Search worker files"
            placeholder="Search worker files…"
            value={query}
            onChange={(e) => handleQueryChange(e.target.value)}
          />
        </InputGroup>
        <div className="flex min-w-48 flex-1 items-center gap-1.5">
          <Input
            data-testid="artifact-library-capture-manual-path"
            aria-label="Add relative file path"
            placeholder="Or enter relative path…"
            value={manualPath}
            onChange={(e) => setManualPath(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                submitManualPath();
              }
            }}
            className="h-8 font-mono text-xs"
          />
          <Button
            size="sm"
            variant="outline"
            data-testid="artifact-library-capture-add-path"
            onClick={submitManualPath}
            disabled={!manualPath.trim()}
          >
            <PlusIcon className="size-3.5" />
            Add
          </Button>
        </div>
      </div>

      <div className="flex flex-col rounded-md border border-border bg-card">
        {!query.trim() && (
          <div className="flex items-center gap-2 border-b border-border px-2.5 py-1.5 text-xs text-muted-foreground">
            {dir !== '.' && (
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="Parent directory"
                data-testid="artifact-library-capture-up"
                onClick={() => handleDirChange(parentDir(dir))}
              >
                <ArrowLeftIcon className="size-3" />
              </Button>
            )}
            <span className="truncate font-mono">{dir === '.' ? 'Project root' : dir}</span>
          </div>
        )}
        <div className="max-h-48 overflow-auto p-1.5">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
              <Spinner className="size-3.5" />
              Loading files…
            </div>
          ) : error ? (
            <p data-testid="artifact-library-capture-files-error" className="px-2 py-3 text-xs text-fail">
              {error}
            </p>
          ) : entries.length === 0 ? (
            <p className="px-2 py-3 text-xs text-muted-foreground">No files found.</p>
          ) : (
            <FileEntriesList
              entries={entries}
              selectedPaths={selectedPaths}
              onOpenDir={handleDirChange}
              onTogglePath={onTogglePath}
            />
          )}
        </div>
      </div>
    </div>
  );
}
