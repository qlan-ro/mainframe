/**
 * FileTreeNode — one row of `FileTree`, recursive over its own children.
 *
 * Split out of `FileTree.tsx` to keep that file under the repo's line limit;
 * behavior (lazy expand, reveal auto-expand/scroll/highlight) is unchanged.
 */
import { StateRow } from '@/features/shared/StateRow';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { WorkingChangeFile } from '@/features/review/use-working-changes';
import { ChangeBadge } from '@/features/shared/ChangeBadge';
import { ChevronRight, ChevronDown } from 'lucide-react';
import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { errorMessage } from '@/lib/error-message';
import { getFileTree, type FileTreeEntry } from '@/lib/api/files';
import type { FileTreeListings } from '@/store/files';
import { emitSurfaceIntent } from '@/store/surface-intents';
import type { TabMode } from '@/store/run-pane';
import { isMacPlatform } from '@/features/shortcuts/platform';
import { FadeLabel } from '@/components/ui/fade-label';
import { FileTreeRowMenu } from './FileTreeRowMenu';
import { openModeForMouseEvent } from './open-mode-from-mouse';
import { isAncestorOf, sortEntries, toFullPath } from './file-tree-utils';
import { useFolderExpansion, usePruneFileTreeListing } from './use-file-tree-memory';
import './file-tree.css';

const ROW =
  'flex h-[26px] w-full items-center gap-1.5 rounded-sm pr-2 text-left text-small text-ink-secondary focus-visible:focus-line-inset';

function emitOpenFile(path: string, mode: TabMode): void {
  emitSurfaceIntent({ type: 'open-file', path, resolved: true, mode });
}

interface NodeProps {
  entry: FileTreeEntry;
  statuses?: Map<string, WorkingChangeFile['status']>;
  joined?: { name: string; path: string; close: () => void };
  depth: number;
  port: number;
  projectId: string;
  chatId?: string;
  draftFolder: string | undefined;
  /** Absolute workspace base (worktree/project path) for Reveal/Copy path actions. */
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
  const [expanded, setOpen] = useFolderExpansion(entry.path);
  const open = !!props.joined || expanded;
  const { children, failed, retry } = useFolderChildren(props, open);
  const rowRef = useRevealRow(entry.path === revealPath, onVerifiedRow);
  useRevealFolder(entry.path, revealPath, onVerifiedRow, open, setOpen);
  const indent = 6 + depth * 14;
  const fullPath = toFullPath(base, entry.path);
  const Icon = open ? ChevronDown : ChevronRight;
  const name = props.joined ? `${props.joined.name}/${entry.name}` : entry.name;
  const path = props.joined?.path ?? entry.path;
  const close = props.joined?.close ?? (() => setOpen(false));
  const only = children?.length === 1 ? children[0] : null;
  if (open && only?.type === 'directory' && revealPath !== entry.path && only.path.startsWith(entry.path + '/')) {
    return <FolderNode {...props} entry={only} joined={{ name, path, close }} />;
  }
  return (
    <>
      <FileTreeRowMenu entry={entry} fullPath={fullPath}>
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
            onRetry={retry}
            testId={`file-tree-retry-${entry.path}`}
          />
        </div>
      )}
      {open &&
        (children ?? []).length > 0 &&
        sortEntries(children!).map((child) => (
          <FileTreeNode {...props} joined={undefined} key={child.path} entry={child} depth={depth + 1} />
        ))}
    </>
  );
}

/** As wide as a folder's arrow, so names of one level line up. */
const ARROW_SLOT = 'flex w-4 shrink-0 justify-center';

function FileNode({ entry, depth, base, revealPath, activeFilePath, onVerifiedRow, statuses }: NodeProps) {
  const indent = 6 + depth * 14;
  const status = statuses?.get(entry.path);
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
        <span className={ARROW_SLOT}>{status && <ChangeBadge status={status} aria-label={status} />}</span>
        <FadeLabel
          tooltip={fullPath}
          tooltipSide="top"
          contentClassName="file-tree-path-tooltip font-mono break-all"
          disableHoverableContent
        >
          {entry.name}
        </FadeLabel>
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

function useFolderChildren({ entry, port, projectId, chatId, draftFolder, listings }: NodeProps, open: boolean) {
  const [cachedChildren, setChildren] = useState<FileTreeEntry[] | null>(null);
  const children = listings?.get(entry.path) ?? cachedChildren;
  usePruneFileTreeListing(entry.path, children);
  const loading = useRef(false);
  const [failed, setFailed] = useState<string>();
  const fetchChildren = useCallback(async () => {
    if (children !== null || loading.current) return;
    loading.current = true;
    try {
      setChildren(await getFileTree(port, projectId, entry.path, folderScope(chatId, draftFolder)));
      setFailed(undefined);
    } catch (err) {
      setFailed(errorMessage(err));
      console.warn('[FileTree] failed to load', entry.path, err);
    } finally {
      loading.current = false;
    }
  }, [children, port, projectId, entry.path, chatId, draftFolder]);

  useEffect(() => {
    if (open) void fetchChildren();
  }, [open, fetchChildren]);

  return { children, failed, retry: fetchChildren };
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
