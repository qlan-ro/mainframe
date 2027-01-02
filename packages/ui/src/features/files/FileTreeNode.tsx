import { StateRow } from '@/features/shared/StateRow';
import { RowBlocks } from '@/features/shared/RowBlocks';
import { expandedPaths, fileTreeMemoryAt, useFileTreeMemory } from '@/store/file-tree-memory';
import { useContext, useEffect, useRef } from 'react';
import type { WorkingChangeFile } from '@/features/review/use-working-changes';
import { ChangeBadge } from '@/features/shared/ChangeBadge';
import { ChevronRight, ChevronDown } from 'lucide-react';
import type { FileTreeEntry } from '@/lib/api/files';
import { emitSurfaceIntent } from '@/store/surface-intents';
import type { TabMode } from '@/store/run-pane';
import { isMacPlatform } from '@/features/shortcuts/platform';
import { FadeLabel } from '@/components/ui/fade-label';
import { FileTreeRowMenu } from './FileTreeRowMenu';
import { openModeForMouseEvent } from './open-mode-from-mouse';
import { isAncestorOf, sortEntries, toFullPath } from './file-tree-utils';
import { FileTreeMemoryRoot, useFolderExpansion, usePruneFileTreeListing } from './use-file-tree-memory';
import type { Reveal } from './use-file-tree-reveal';
import type { FolderListings } from './use-folder-listings';
import './file-tree.css';

const ROW =
  'flex h-7 w-full items-center gap-1.5 rounded-sm pr-2 text-left text-small text-ink-secondary focus-visible:focus-line-inset';

function emitOpenFile(path: string, mode: TabMode): void {
  emitSurfaceIntent({ type: 'open-file', path, resolved: true, mode });
}

interface NodeProps {
  entry: FileTreeEntry;
  statuses: Map<string, WorkingChangeFile['status']>;
  joined?: { name: string; path: string; close: () => void };
  depth: number;
  /** Absolute workspace base (worktree/project path) for Reveal/Copy path actions. */
  base: string | undefined;
  folders: FolderListings;
  reveal: Reveal | null;
  /** Off while another list covers the tree. */
  visible: boolean;
  /** Path of the file currently open in the active tab. */
  activeFilePath: string | null;
  onFindInFolder: (path: string) => void;
  onRefresh: () => void;
}

export function TreeEntries({ entries, ...props }: Omit<NodeProps, 'entry'> & { entries: FileTreeEntry[] }) {
  const root = useContext(FileTreeMemoryRoot);
  const expanded = useFileTreeMemory(({ roots }) =>
    root === undefined ? undefined : fileTreeMemoryAt(roots, root)?.expanded,
  );
  const open = expanded && expandedPaths(expanded);
  const target = props.reveal?.path;
  return (
    <RowBlocks
      rows={sortEntries(entries)}
      keep={({ path, type }) =>
        path === target ||
        (type === 'directory' &&
          (open?.has(path) ||
            (root === undefined && props.folders.listings.has(path)) ||
            !!(target && isAncestorOf(path, target))))
      }
      renderRow={(entry) => <FileTreeNode key={entry.path} {...props} entry={entry} />}
    />
  );
}

export function FileTreeNode(props: NodeProps) {
  return props.entry.type === 'directory' ? <FolderNode {...props} /> : <FileNode {...props} />;
}

function FolderNode(props: NodeProps) {
  const { entry, depth, base, folders, reveal, visible } = props;
  const [expanded, setOpen] = useFolderExpansion(entry.path);
  const open = !!props.joined || expanded;
  const children = useFolderChildren(entry.path, folders, open);
  const failed = folders.failures.get(entry.path);
  const rowRef = useRevealRow(entry.path, reveal, visible);
  useRevealFolder(entry.path, reveal, open, setOpen);
  const indent = 6 + depth * 16;
  const fullPath = toFullPath(base, entry.path);
  const Icon = open ? ChevronDown : ChevronRight;
  const name = props.joined ? `${props.joined.name}/${entry.name}` : entry.name;
  const path = props.joined?.path ?? entry.path;
  const close = props.joined?.close ?? (() => setOpen(false));
  const only = children?.length === 1 ? children[0] : null;
  if (open && only?.type === 'directory' && reveal?.path !== entry.path) {
    return <FolderNode {...props} entry={only} joined={{ name, path, close }} />;
  }
  return (
    <>
      <FileTreeRowMenu
        entry={entry}
        fullPath={fullPath}
        onFindInFolder={() => props.onFindInFolder(entry.path)}
        onRefresh={props.onRefresh}
      >
        <button
          data-testid={`file-tree-row-${path}`}
          ref={rowRef}
          data-kind="directory"
          data-listing-pending={open && children === null && !failed ? true : undefined}
          type="button"
          onClick={() => (open ? close() : setOpen(true))}
          style={{ paddingLeft: indent }}
          aria-expanded={open}
          className={`${ROW} hover:bg-sidebar-accent`}
        >
          <Icon size={16} className="flex-shrink-0 text-muted-foreground" />
          <FadeLabel
            tooltip={fullPath}
            tooltipSide="top"
            contentClassName="file-tree-path-tooltip font-mono break-all"
            disableHoverableContent
          >
            {props.joined && <span className="text-muted-foreground">{props.joined.name}/</span>}
            {entry.name}
          </FadeLabel>
        </button>
      </FileTreeRowMenu>
      {open && failed && children === null && (
        <div style={{ paddingLeft: indent }}>
          <StateRow
            state="failed"
            message="Couldn’t load this folder"
            reason={failed}
            onRetry={() => folders.load(entry.path)}
            testId={`file-tree-retry-${entry.path}`}
          />
        </div>
      )}
      {open && children && <TreeEntries {...props} entries={children} joined={undefined} depth={depth + 1} />}
    </>
  );
}

function FileNode({ entry, depth, base, reveal, visible, activeFilePath, statuses }: NodeProps) {
  const indent = 6 + depth * 16;
  const status = statuses.get(entry.path);
  const isRevealTarget = entry.path === reveal?.path;
  const isSelected = entry.path === activeFilePath;
  const rowRef = useRevealRow(entry.path, reveal, visible);
  const fullPath = toFullPath(base, entry.path);
  return (
    <FileTreeRowMenu entry={entry} fullPath={fullPath}>
      <button
        ref={rowRef}
        data-testid={`file-tree-row-${entry.path}`}
        data-kind="file"
        data-highlighted={isRevealTarget ? 'true' : undefined}
        aria-current={isSelected || undefined}
        type="button"
        onClick={(e) => emitOpenFile(entry.path, openModeForMouseEvent(e, isMacPlatform()))}
        onDoubleClick={() => emitOpenFile(entry.path, 'permanent')}
        onMouseUp={(e) => {
          if (e.button === 1) emitOpenFile(entry.path, 'permanent');
        }}
        style={{ paddingLeft: indent }}
        className={[
          ROW,
          isSelected || isRevealTarget ? 'bg-chrome-selected text-foreground' : 'hover:bg-sidebar-accent',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <span className="w-4 shrink-0" />
        <FadeLabel
          className="flex-1"
          tooltip={fullPath}
          tooltipSide="top"
          contentClassName="file-tree-path-tooltip font-mono break-all"
          disableHoverableContent
        >
          {entry.name}
        </FadeLabel>
        {status && <ChangeBadge status={status} aria-label={status} />}
      </button>
    </FileTreeRowMenu>
  );
}

function useRevealRow(path: string, reveal: Reveal | null, visible: boolean) {
  const rowRef = useRef<HTMLButtonElement>(null);
  const scrolledFor = useRef<Reveal | null>(null);
  useEffect(() => {
    if (!visible || reveal?.path !== path || scrolledFor.current === reveal) return;
    // After the tree has put back its own place.
    const frame = requestAnimationFrame(() => {
      scrolledFor.current = reveal;
      rowRef.current?.scrollIntoView({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [path, reveal, visible]);
  return rowRef;
}

function useFolderChildren(path: string, { listings, load, revision }: FolderListings, open: boolean) {
  const children = listings.get(path)?.filter((child) => isAncestorOf(path, child.path)) ?? null;
  usePruneFileTreeListing(path, children);
  useEffect(() => {
    if (open) void load(path);
  }, [open, load, path, revision]);
  return children;
}

function useRevealFolder(path: string, reveal: Reveal | null, open: boolean, setOpen: (open: boolean) => void) {
  // Once per reveal, or a folder above the file could never be collapsed.
  const openedFor = useRef<Reveal | null>(null);
  useEffect(() => {
    if (!reveal || !isAncestorOf(path, reveal.path) || openedFor.current === reveal) return;
    openedFor.current = reveal;
    if (!open) setOpen(true);
  }, [path, reveal, open, setOpen]);
}
