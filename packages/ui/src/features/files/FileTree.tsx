/**
 * FileTree — a lazy, expandable project file tree for the workspace's
 * docked Files sidebar.
 *
 * Directories fetch their children on first expand via `getFileTree(dir)`
 * (the daemon returns a single level per call). Clicking a file emits the
 * `open-file` surface intent — the same path the chat tool-cards use — so the
 * workspace surface lights and the file opens as a tab. No `layout/` import.
 *
 * The header row (workspace-root label, refresh, collapse) sits in
 * `SidebarHeader` so it never scrolls; only the rows scroll, inside
 * `SidebarScrollRegion` (the shared scroll-fade primitive `SessionSidebar`
 * also uses — see that file for why a hand-rolled `overflow-y-auto` isn't
 * used here). Both live under the single `data-testid="file-tree"` root so
 * the root label stays reachable via that testid (e2e right-clicks it).
 *
 * Reveal support: when the files store has a `revealTarget`, the tree
 * auto-expands ancestor directories, scrolls the target row into view, and
 * transiently highlights it. The target is consumed (cleared) on mount so a
 * subsequent remount does not re-trigger the reveal.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCw, X } from 'lucide-react';
import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { getFileTree, type FileTreeEntry } from '@/lib/api/files';
import { useLayoutStore } from '@/store/layout';
import { activeFileTab } from '@/store/run-pane-file-tabs';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { SidebarHeader } from '@/components/ui/sidebar';
import { Hint } from '@/components/ui/hint';
import { FileTreeRowMenu } from './FileTreeRowMenu';
import { FileTreeNode } from './FileTreeNode';
import { useFileTreeReveal } from './use-file-tree-reveal';
import { SidebarScrollRegion } from '@/features/shared/SidebarScrollRegion';
import { daemonScopedKey } from '@/lib/daemon/daemon-scoped-storage';
import { placeKey } from '@/lib/place-key';
import { useFileTreeMemory } from '@/store/file-tree-memory';
import { FileTreeMemoryRoot, usePruneFileTreeListing } from './use-file-tree-memory';
import { FileTreeScrollContent } from './FileTreeScrollContent';
import { lastSegment, sortEntries } from './file-tree-utils';

const HEADER_ACTION =
  'inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-sidebar-accent hover:text-foreground focus-visible:focus-line';

interface FileTreeProps {
  port: number;
  projectId: string;
  chatId?: string;
  draftFolder: string | undefined;
  /** Renders the panel-close control next to Refresh — the tree's
   *  project-name row IS the docked Files sidebar's header (no separate row). */
  onCollapse?: () => void;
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
  const [error, setError] = useState(false);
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
        setError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [port, projectId, chatId, draftFolder, refreshKey]);

  const refresh = useCallback(() => {
    refreshListings();
    setRoots(null);
    setError(false);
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

type FileTreeViewProps = FileTreeProps & { base?: string; root?: string };

function FileTreeView(props: FileTreeViewProps) {
  const { port, projectId, chatId, draftFolder, onCollapse, base, root } = props;
  const activeTabPath = useLayoutStore((s) => activeFileTab(s.run)?.path ?? null);
  const { displayedRoots, error, refresh, revealPath, listings, onVerifiedRow, clearReveal } = useFileTreeRows(props);
  const { collapseAll, collapseKey, scrollReset } = useCollapseFileTree(root, clearReveal);

  if (error && displayedRoots === null) {
    return <div className="px-3 py-4 text-meta/[1.45] text-muted-foreground">Couldn't load files.</div>;
  }
  if (displayedRoots === null) {
    return <div className="px-3 py-4 text-meta/[1.45] text-muted-foreground">Loading…</div>;
  }
  if (displayedRoots.length === 0) {
    return <div className="px-3 py-4 text-meta/[1.45] text-muted-foreground">No files.</div>;
  }

  return (
    <div data-testid="file-tree" className="flex min-h-0 flex-1 flex-col">
      <FileTreeHeader label={base ?? projectId} refresh={refresh} collapseAll={collapseAll} onCollapse={onCollapse} />
      <SidebarScrollRegion key={collapseKey}>
        <FileTreeScrollContent scrollReset={scrollReset}>
          {sortEntries(displayedRoots).map((entry) => (
            <FileTreeNode
              key={entry.path}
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
    </div>
  );
}

function FileTreeHeader({
  label,
  refresh,
  collapseAll,
  onCollapse,
}: {
  label: string;
  refresh: () => void;
  collapseAll: () => void;
  onCollapse?: () => void;
}) {
  return (
    <SidebarHeader className="h-9 shrink-0 flex-row items-center gap-0 py-0 pr-1.5 pl-3">
      <FileTreeRowMenu entry={{ name: '.', path: '.', type: 'directory' }} fullPath={label} onCollapseAll={collapseAll}>
        <span
          className="flex-1 truncate text-label/[1.45] font-medium text-muted-foreground"
          title={lastSegment(label)}
        >
          {onCollapse ? 'Files' : lastSegment(label)}
        </span>
      </FileTreeRowMenu>
      <Hint label="Refresh">
        <button data-testid="file-tree-refresh" type="button" onClick={refresh} className={HEADER_ACTION}>
          <RotateCw size={16} />
        </button>
      </Hint>
      {onCollapse && (
        <Hint label="Collapse files">
          <button data-testid="workspace-files-collapse" type="button" onClick={onCollapse} className={HEADER_ACTION}>
            <X size={16} />
          </button>
        </Hint>
      )}
    </SidebarHeader>
  );
}
