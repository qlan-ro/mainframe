import { Hint } from '@/components/ui/hint';
import { StateRow } from '@/features/shared/StateRow';
import { MenuSearchField, MenuSearchInput } from '@/components/ui/menu-search';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { WorkingChangeFile } from '@/features/review/use-working-changes';
import { ChangedFiles, SearchFiles, useFindFile } from './FilesList';
import { useCallback, useEffect, useRef, useState } from 'react';
import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { getFileTree, type FileTreeEntry } from '@/lib/api/files';
import { useLayoutStore } from '@/store/layout';
import { activeFileTab } from '@/store/run-pane-file-tabs';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { SidebarHeader } from '@/components/ui/sidebar';

import { FileTreeRowMenu } from './FileTreeRowMenu';
import { FileTreeNode } from './FileTreeNode';
import { useFileTreeReveal } from './use-file-tree-reveal';
import { SidebarScrollRegion } from '@/features/shared/SidebarScrollRegion';
import { daemonScopedKey } from '@/lib/daemon/daemon-scoped-storage';
import { placeKey } from '@/lib/place-key';
import { useFileTreeMemory, type FileListChoice } from '@/store/file-tree-memory';
import { FileTreeMemoryRoot, usePruneFileTreeListing } from './use-file-tree-memory';
import { FileTreeScrollContent } from './FileTreeScrollContent';
import { lastSegment, sortEntries } from './file-tree-utils';

interface FileTreeProps {
  port: number;
  projectId: string;
  chatId?: string;
  draftFolder: string | undefined;
  changes?: WorkingChangeFile[];
  refreshChanges?: () => void;
}

const placeOf = ({ port, projectId, chatId, draftFolder }: FileTreeProps) =>
  placeKey(port, projectId, chatId, draftFolder);

export function FileTree(props: FileTreeProps) {
  const place = placeOf(props);
  const base = useActiveBasesStore(({ bases, tree }) =>
    tree && placeOf(tree) !== place ? undefined : (bases.worktreePath ?? bases.projectPath),
  );
  const root = base ? daemonScopedKey(base) : undefined;
  return (
    <FileTreeMemoryRoot value={root}>
      <FileTreeView key={JSON.stringify([root, place])} {...props} base={base} root={root} />
    </FileTreeMemoryRoot>
  );
}

function useFileTreeRows({ port, projectId, chatId, draftFolder }: FileTreeProps) {
  const [roots, setRoots] = useState<FileTreeEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const { revealPath, listings, onVerifiedRow, refreshListings, clearReveal } = useFileTreeReveal(
    port,
    projectId,
    chatId,
    draftFolder,
  );
  const displayedRoots = listings?.get('.') ?? roots;

  useEffect(() => {
    let cancelled = false;
    getFileTree(port, projectId, '.', folderScope(chatId, draftFolder))
      .then((entries) => {
        if (!cancelled) setRoots(entries);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.warn('[FileTree] failed to load root', projectId, err);
        setError(err instanceof Error ? err.message : 'The worker didn’t answer');
      });
    return () => {
      cancelled = true;
    };
  }, [port, projectId, chatId, draftFolder, refreshKey]);

  const refresh = useCallback(() => {
    refreshListings();
    setRoots(null);
    setError(null);
    setRefreshKey((k) => k + 1);
  }, [refreshListings]);

  usePruneFileTreeListing('.', displayedRoots);
  return { displayedRoots, error, refresh, revealPath, listings, onVerifiedRow, clearReveal };
}

function useCollapseFileTree(root: string | undefined, clearReveal: () => void) {
  const clear = useFileTreeMemory((s) => s.clear);
  const [collapseKey, setCollapseKey] = useState(0);
  const scrollReset = useRef(0);
  const collapseAll = () => {
    scrollReset.current++;
    clearReveal();
    if (root !== undefined) clear(root);
    setCollapseKey((key) => key + 1);
  };
  return { collapseAll, collapseKey, scrollReset };
}

/** The list picked last in this place. The panel goes away and comes back while the person works. */
function useFileListChoice(place: string, revealPath: string | null) {
  const remember = useFileTreeMemory((s) => s.choose);
  const picked = useState(() => (revealPath ? undefined : useFileTreeMemory.getState().choices[place]));
  const [choice] = picked;
  useEffect(() => {
    if (choice) remember(place, choice);
  }, [place, choice, remember]);
  return picked;
}

type FileTreeViewProps = FileTreeProps & { base?: string; root?: string };

function FileTreeView(props: FileTreeViewProps) {
  const { port, projectId, chatId, draftFolder, changes = [], base, root } = props;
  const activeTabPath = useLayoutStore((s) => activeFileTab(s.run)?.path ?? null);
  const { displayedRoots, error, refresh, revealPath, listings, onVerifiedRow, clearReveal } = useFileTreeRows(props);
  const { collapseAll, collapseKey, scrollReset } = useCollapseFileTree(root, clearReveal);

  const [query, setQuery] = useState('');
  const find = useFindFile({ ...props, query: query.trim() });
  const [choice, choose] = useFileListChoice(placeOf(props), revealPath);
  const reveal = onVerifiedRow ?? revealPath;
  const [lastReveal, setLastReveal] = useState({ reveal });
  if (lastReveal.reveal !== reveal) {
    setLastReveal({ reveal });
    if (revealPath) {
      choose('all');
      setQuery('');
    }
  }
  const changed = changes.length > 0 && (choice === 'changes' || (choice === undefined && !revealPath));
  const statuses = new Map(changes.map((f) => [f.path, f.status]));
  const showTree = !changed && !query.trim();
  return (
    <div data-testid="file-tree" className="flex min-h-0 flex-1 flex-col">
      <SidebarHeader className="gap-1 p-1.5">
        <MenuSearchField>
          <MenuSearchInput
            type="search"
            aria-label="Find a file"
            data-testid="files-find"
            placeholder="Find a file"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === 'Escape' && query) {
                event.preventDefault();
                setQuery('');
              } else if (query.trim()) find.handleKeyDown(event);
            }}
          />
        </MenuSearchField>
        {!query.trim() && (
          <FileTreeHeader
            label={base ?? projectId}
            count={changes.length}
            changed={changed}
            choose={choose}
            refresh={() => {
              refresh();
              props.refreshChanges?.();
            }}
            collapseAll={collapseAll}
          />
        )}
      </SidebarHeader>
      {query.trim() ? (
        <SearchFiles find={find} />
      ) : (
        changed && (
          <ChangedFiles files={changes} active={activeTabPath} rootName={base ? lastSegment(base) : 'Project folder'} />
        )
      )}
      <div className={showTree ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
        {!displayedRoots?.length && (
          <div className="px-3 py-1">
            {error ? (
              <StateRow
                state="failed"
                message="Couldn’t load files"
                reason={error}
                onRetry={refresh}
                testId="files-retry"
              />
            ) : displayedRoots ? (
              <StateRow state="empty" message="This folder is empty" />
            ) : (
              <StateRow state="loading" message="Loading files…" onRetry={refresh} testId="files-retry" />
            )}
          </div>
        )}
        {displayedRoots && (
          <SidebarScrollRegion key={collapseKey}>
            <FileTreeScrollContent scrollReset={scrollReset}>
              {sortEntries(displayedRoots).map((entry) => (
                <FileTreeNode
                  key={entry.path}
                  statuses={statuses}
                  entry={entry}
                  depth={0}
                  port={port}
                  projectId={projectId}
                  chatId={chatId}
                  draftFolder={draftFolder}
                  base={base}
                  revealPath={revealPath}
                  listings={listings}
                  onVerifiedRow={onVerifiedRow}
                  activeFilePath={activeTabPath}
                />
              ))}
            </FileTreeScrollContent>
          </SidebarScrollRegion>
        )}
      </div>
    </div>
  );
}

const FILTER =
  'h-7 flex-none rounded-md! px-2.5 text-xs text-muted-foreground data-[state=on]:bg-chrome-chip data-[state=on]:text-foreground';

function FileTreeHeader({
  label,
  refresh,
  collapseAll,
  count,
  changed,
  choose,
}: {
  label: string;
  refresh: () => void;
  collapseAll: () => void;
  count: number;
  changed: boolean;
  choose: (choice: FileListChoice) => void;
}) {
  return (
    <FileTreeRowMenu
      entry={{ name: '.', path: '.', type: 'directory' }}
      fullPath={label}
      onCollapseAll={collapseAll}
      onRefresh={refresh}
    >
      <div data-testid="file-tree-root">
        <Hint label={lastSegment(label)}>
          <ToggleGroup
            type="single"
            size="sm"
            className="gap-1 pl-1"
            value={changed ? 'changes' : 'all'}
            onValueChange={(v) => {
              if (v === 'changes' || v === 'all') choose(v);
            }}
            aria-label={`Files of ${lastSegment(label)}`}
          >
            <ToggleGroupItem className={FILTER} value="changes" disabled={!count} data-testid="files-changed">
              Changed {count}
            </ToggleGroupItem>
            <ToggleGroupItem className={FILTER} value="all" data-testid="files-all">
              All files
            </ToggleGroupItem>
          </ToggleGroup>
        </Hint>
      </div>
    </FileTreeRowMenu>
  );
}
