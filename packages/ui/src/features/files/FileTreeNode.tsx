/**
 * FileTreeNode — one row of `FileTree`, recursive over its own children.
 *
 * Split out of `FileTree.tsx` to keep that file under the repo's line limit;
 * behavior (lazy expand, reveal auto-expand/scroll/highlight) is unchanged.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { FileText, Folder, FolderOpen } from 'lucide-react';
import { getFileTree, type FileTreeEntry } from '@/lib/api/files';
import type { FileTreeListings } from '@/store/files';
import { emitSurfaceIntent } from '@/store/surface-intents';
import type { TabMode } from '@/store/run-pane';
import { isMacPlatform } from '@/features/shortcuts/platform';
import { TruncatedWithTooltip } from '@/components/ui/truncated-with-tooltip';
import { FileTreeRowMenu } from './FileTreeRowMenu';
import { openModeForMouseEvent } from './open-mode-from-mouse';
import { isAncestorOf, sortEntries, toFullPath } from './file-tree-utils';
import { useFolderExpansion, usePruneFileTreeListing } from './use-file-tree-memory';
import './file-tree.css';

const ROW =
  'flex h-[26px] w-full items-center gap-1.5 rounded-sm pr-2 text-left text-small text-ink-secondary focus-visible:focus-line-inset';

/** Emits `open-file`, adding `mode` only when it isn't the default preview — keeps existing exact-shape assertions green. */
function emitOpenFile(path: string, mode: TabMode): void {
  emitSurfaceIntent(mode === 'permanent' ? { type: 'open-file', path, mode } : { type: 'open-file', path });
}

interface NodeProps {
  entry: FileTreeEntry;
  depth: number;
  port: number;
  projectId: string;
  chatId?: string;
  /** Absolute workspace base (worktree/project path) for Reveal/Copy Path actions. */
  base: string | undefined;
  /** Normalized relative path to reveal, or null when no reveal is pending. */
  revealPath: string | null;
  listings?: FileTreeListings;
  onVerifiedRow?: (row: HTMLButtonElement) => (() => void) | undefined;
  /** Path of the file currently open in the active tab. */
  activeFilePath: string | null;
}

export function FileTreeNode(props: NodeProps) {
  return props.entry.type === 'directory' ? <FolderNode {...props} /> : <FileNode {...props} />;
}

function FolderNode(props: NodeProps) {
  const { entry, depth, base, revealPath, onVerifiedRow } = props;
  const [open, setOpen] = useFolderExpansion(entry.path);
  const { children, failed } = useFolderChildren(props, open);
  const rowRef = useRevealRow(entry.path === revealPath, onVerifiedRow);
  useRevealFolder(entry.path, revealPath, onVerifiedRow, open, setOpen);
  const indent = 6 + depth * 14;
  const fullPath = toFullPath(base, entry.path);
  const Icon = open ? FolderOpen : Folder;
  return (
    <>
      <FileTreeRowMenu entry={entry} fullPath={fullPath}>
        <button
          data-testid={`file-tree-row-${entry.path}`}
          ref={rowRef}
          data-kind="directory"
          data-listing-pending={open && children === null && !failed ? true : undefined}
          type="button"
          onClick={() => setOpen(!open)}
          style={{ paddingLeft: indent }}
          aria-expanded={open}
          className={`${ROW} hover:bg-sidebar-accent`}
        >
          <Icon size={16} className="flex-shrink-0 text-muted-foreground" />
          <TruncatedWithTooltip
            text={entry.name}
            tooltip={fullPath}
            className="min-w-0"
            contentClassName="file-tree-path-tooltip font-mono break-all"
            delayDuration={500}
            skipDelayDuration={0}
            disableHoverableContent
          />
        </button>
      </FileTreeRowMenu>
      {open &&
        (children ?? []).length > 0 &&
        sortEntries(children!).map((child) => (
          <FileTreeNode {...props} key={child.path} entry={child} depth={depth + 1} />
        ))}
    </>
  );
}

function FileNode({ entry, depth, base, revealPath, activeFilePath, onVerifiedRow }: NodeProps) {
  const indent = 6 + depth * 14;
  const isRevealTarget = entry.path === revealPath;
  const isSelected = entry.path === activeFilePath;
  const rowRef = useRevealRow(isRevealTarget, onVerifiedRow);
  const fullPath = toFullPath(base, entry.path);
  return (
    <FileTreeRowMenu entry={entry} fullPath={fullPath}>
      <button
        ref={rowRef}
        data-testid={`file-tree-row-${entry.path}`}
        data-kind="file"
        data-highlighted={isRevealTarget ? 'true' : undefined}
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
        <FileText size={16} className="flex-shrink-0 text-muted-foreground" />
        <TruncatedWithTooltip
          text={entry.name}
          tooltip={fullPath}
          className="min-w-0"
          contentClassName="file-tree-path-tooltip font-mono break-all"
          delayDuration={500}
          skipDelayDuration={0}
          disableHoverableContent
        />
      </button>
    </FileTreeRowMenu>
  );
}

function useRevealRow(isRevealTarget: boolean, onVerifiedRow: NodeProps['onVerifiedRow']) {
  const rowRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!isRevealTarget || rowRef.current === null) return;
    if (onVerifiedRow) return onVerifiedRow(rowRef.current);
    rowRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [isRevealTarget, onVerifiedRow]);

  return rowRef;
}

function useFolderChildren(
  { entry, port, projectId, chatId, listings }: Pick<NodeProps, 'entry' | 'port' | 'projectId' | 'chatId' | 'listings'>,
  open: boolean,
) {
  const [cachedChildren, setChildren] = useState<FileTreeEntry[] | null>(null);
  const children = listings?.get(entry.path) ?? cachedChildren;
  usePruneFileTreeListing(entry.path, children);
  const loading = useRef(false);
  const [failed, setFailed] = useState(false);
  const fetchChildren = useCallback(async () => {
    if (children !== null || loading.current) return;
    loading.current = true;
    try {
      setChildren(await getFileTree(port, projectId, entry.path, chatId));
    } catch (err) {
      setFailed(true);
      console.warn('[FileTree] failed to load', entry.path, err);
    } finally {
      loading.current = false;
    }
  }, [children, port, projectId, entry.path, chatId]);

  useEffect(() => {
    if (open) void fetchChildren();
  }, [open, fetchChildren]);

  return { children, failed };
}

function useRevealFolder(
  path: string,
  revealPath: string | null,
  onVerifiedRow: NodeProps['onVerifiedRow'],
  open: boolean,
  setOpen: (open: boolean) => void,
) {
  const isRevealAncestor = revealPath !== null && isAncestorOf(path, revealPath);
  // Auto-expand ancestor directories to reach the reveal target — but only ONCE
  // per reveal. The latch is load-bearing: without it, collapsing an ancestor of
  // the last-revealed file re-fires this effect (open flips to false while the
  // node is still a reveal-ancestor) and immediately re-opens it, making the
  // folder impossible to collapse. Keyed on revealPath so a NEW reveal re-arms it.
  const reveal = onVerifiedRow ?? revealPath;
  const autoExpandedRevealRef = useRef<typeof reveal>(null);
  useEffect(() => {
    if (!isRevealAncestor || revealPath === null) return;
    if (autoExpandedRevealRef.current === reveal) return;
    autoExpandedRevealRef.current = reveal;
    if (open) return;
    setOpen(true);
  }, [isRevealAncestor, revealPath, reveal, open, setOpen]);
}
