/**
 * FileTreeRowMenu — the right-click context menu shared by file-tree rows
 * (files, folders, and the project root header). Parity with the desktop
 * FilesTab menu: Find in file/folder · Reveal in Finder · Copy path · Copy
 * Relative Path. `fullPath` is the absolute on-disk path (worktree/project base
 * + relative); the Copy/Reveal actions need it, Find scopes by the relative path.
 *
 * Reveal in Finder is local-only — it opens the OS file manager on the *app's*
 * machine, which only makes sense when the daemon shares that filesystem. On
 * another worker the row says so and does nothing.
 */
import type { ReactNode } from 'react';
import type { FileTreeEntry } from '@/lib/api/files';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { fileElsewhere } from '@/features/viewers/viewer-file-path';
import { useHost } from '@/lib/host';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useDaemonIsLocal } from '@/lib/daemon/use-daemon-is-local';
import { writeToClipboard } from '@/lib/editor/copy-reference';
import { useLayoutStore } from '@/store/layout';
import { findOpenFileTab } from '@/store/run-pane-file-tabs';
import { kindForPath } from '@/store/intent-subscriber';
import { useActiveBasesStore } from '@/store/active-bases-store';

interface FileTreeRowMenuProps {
  entry: FileTreeEntry;
  /** Absolute on-disk path for Reveal/Copy path; falls back to the relative path when no base is known. */
  fullPath: string;
  children: ReactNode;
  onRefresh?: () => void;
  onCollapseAll?: () => void;
}

/**
 * "Keep open" — files only, hidden once already open as permanent. A child
 * component (not inlined in `FileTreeRowMenu`) so the layout-store
 * subscription exists only while the menu is mounted, matching Radix's lazy
 * mount of `ContextMenuContent`.
 */
function KeepOpenMenuItem({ entry }: { entry: FileTreeEntry }) {
  const scopeKey = useActiveBasesStore((s) => s.scopeKey ?? undefined);
  const kind = kindForPath(entry.path);
  const target = { kind, path: entry.path, scopeKey, daemonId: kind === 'html' ? getActiveDaemon().id : undefined };
  const existing = useLayoutStore((s) => findOpenFileTab(s.run, target));
  const alreadyPermanent = existing != null && (existing.mode ?? 'permanent') === 'permanent';
  if (entry.type === 'directory' || alreadyPermanent) return null;
  return (
    <ContextMenuItem
      data-testid={`file-tree-keep-open-${entry.path}`}
      onSelect={() => emitSurfaceIntent({ type: 'open-file', resolved: true, path: entry.path, mode: 'permanent' })}
    >
      Keep open
    </ContextMenuItem>
  );
}

export function FileTreeRowMenu({ entry, fullPath, children, onCollapseAll, onRefresh }: FileTreeRowMenuProps) {
  const host = useHost();
  const isLocalDaemon = useDaemonIsLocal();
  const isDir = entry.type === 'directory';
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem
          data-testid={isDir ? 'file-tree-find-in-folder' : 'file-tree-find-in-file'}
          onSelect={() =>
            emitSurfaceIntent({
              type: 'open-find-in-path',
              scopePath: entry.path,
              scopeType: isDir ? 'directory' : 'file',
            })
          }
        >
          {isDir ? 'Find in folder' : 'Find in file'}
        </ContextMenuItem>
        <ContextMenuSeparator />
        {onRefresh && (
          <ContextMenuItem data-testid="file-tree-refresh" onSelect={onRefresh}>
            Refresh
          </ContextMenuItem>
        )}
        {onCollapseAll && (
          <ContextMenuItem data-testid="file-tree-collapse-all" onSelect={onCollapseAll}>
            Collapse all
          </ContextMenuItem>
        )}
        <KeepOpenMenuItem entry={entry} />
        <ContextMenuItem
          data-testid="file-tree-reveal"
          disabledReason={isLocalDaemon ? undefined : fileElsewhere()}
          onSelect={() => void host.fs.showItemInFolder(fullPath)}
        >
          Reveal in Finder
        </ContextMenuItem>
        <ContextMenuItem data-testid="file-tree-copy-path" onSelect={() => void writeToClipboard(fullPath)}>
          Copy path
        </ContextMenuItem>
        <ContextMenuItem data-testid="file-tree-copy-relative-path" onSelect={() => void writeToClipboard(entry.path)}>
          Copy relative path
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
