import { AlertCircleIcon, LockIcon, PlusIcon, RefreshCwIcon, SearchIcon } from 'lucide-react';
import type { ArtifactDraftSummary } from '@/lib/api/artifacts';
import { cn } from '@/lib/utils';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';

interface DraftListPaneProps {
  drafts: ArtifactDraftSummary[];
  loading: boolean;
  error: string | null;
  search: string;
  selectedId: string | null;
  onSearchChange: (value: string) => void;
  onSelect: (draftId: string) => void;
  onRetry: () => void;
  /** Absent where capture is not offered, such as a linked worker's drafts. */
  onStartCapture?: () => void;
}

function formatUpdatedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function DraftListPane({
  drafts,
  loading,
  error,
  search,
  selectedId,
  onSearchChange,
  onSelect,
  onRetry,
  onStartCapture,
}: DraftListPaneProps) {
  const query = search.trim().toLowerCase();
  const filtered = query
    ? drafts.filter((d) => d.title.toLowerCase().includes(query) || d.entrypoint.toLowerCase().includes(query))
    : drafts;

  return (
    <aside
      aria-label="Private drafts"
      data-testid="artifact-library-list-pane"
      className="flex w-64 shrink-0 flex-col border-r border-border bg-sidebar text-sidebar-foreground"
    >
      <div className="flex flex-col gap-2 border-b border-border p-3">
        <div className="relative">
          <SearchIcon
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            data-testid="artifact-library-search"
            aria-label="Search private drafts"
            placeholder="Search drafts…"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            className="h-8 pl-8 text-xs"
          />
        </div>
        {onStartCapture && (
          <Button
            size="sm"
            variant="outline"
            data-testid="artifact-library-open-capture"
            className="w-full justify-start"
            onClick={onStartCapture}
          >
            <PlusIcon className="size-3.5" />
            Capture files
          </Button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-2">
        {loading && drafts.length === 0 ? (
          <div
            data-testid="artifact-library-list-loading"
            className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground"
          >
            <Spinner className="size-3.5" />
            Loading drafts…
          </div>
        ) : error ? (
          <Alert variant="fail" data-testid="artifact-library-list-error" className="p-3">
            <AlertCircleIcon className="size-4" />
            <AlertTitle className="text-xs">Couldn’t load drafts</AlertTitle>
            <AlertDescription className="text-xs">
              <p>{error}</p>
              <Button size="xs" variant="outline" data-testid="artifact-library-list-retry" onClick={onRetry}>
                <RefreshCwIcon className="size-3" />
                Retry
              </Button>
            </AlertDescription>
          </Alert>
        ) : filtered.length === 0 ? (
          <div
            data-testid="artifact-library-list-empty"
            className="flex flex-col items-center gap-2 px-3 py-8 text-center"
          >
            <LockIcon className="size-5 text-muted-foreground" aria-hidden />
            <p className="text-xs text-muted-foreground">
              {drafts.length > 0
                ? 'No drafts match your search.'
                : onStartCapture
                  ? 'No private drafts yet. Capture project files to create an independent snapshot.'
                  : 'No private drafts yet.'}
            </p>
          </div>
        ) : (
          <ul className="flex flex-col gap-1" role="list">
            {filtered.map((draft) => {
              const active = draft.id === selectedId;
              return (
                <li key={draft.id}>
                  <button
                    type="button"
                    data-testid={`artifact-library-draft-${draft.id}`}
                    aria-current={active ? 'true' : undefined}
                    onClick={() => onSelect(draft.id)}
                    className={cn(
                      'flex w-full min-w-0 flex-col gap-0.5 rounded-md px-2.5 py-2 text-left transition-colors outline-none focus-visible:focus-line-inset',
                      active
                        ? 'bg-sidebar-selection text-foreground'
                        : 'text-sidebar-foreground hover:bg-sidebar-accent',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <LockIcon className="size-3 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{draft.title}</span>
                    </span>
                    <span className="truncate pl-4.5 font-mono text-xs text-muted-foreground">{draft.entrypoint}</span>
                    <span className="pl-4.5 text-xs text-muted-foreground">
                      {draft.base ? `From v${draft.base.version} · ` : null}rev {draft.revision} ·{' '}
                      {formatUpdatedAt(draft.updatedAt)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
