/**
 * The right-click menu of the tree's files, folders and header. `fullPath` is the
 * absolute path on disk, which Copy path and Reveal need.
 *
 * Reveal in Finder opens the file manager of the app's own machine, so on another
 * worker the row says so and does nothing.
 */
import { useRef, type ReactNode } from 'react';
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
import { mfToast } from '@/lib/toast';
import { errorMessage } from '@/lib/error-message';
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
  onFindInFolder?: () => void;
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

export function FileTreeRowMenu(props: FileTreeRowMenuProps) {
  const { entry, fullPath, children, onFindInFolder, onCollapseAll, onRefresh } = props;
  const finding = useRef(false);
  const host = useHost();
  const isLocalDaemon = useDaemonIsLocal();
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent
        onCloseAutoFocus={(event) => {
          if (!finding.current) return;
          finding.current = false;
          event.preventDefault();
          onFindInFolder?.();
        }}
      >
        {onFindInFolder && (
          <>
            <ContextMenuItem data-testid="file-tree-find-in-folder" onSelect={() => void (finding.current = true)}>
              Find in folder
            </ContextMenuItem>
            <ContextMenuSeparator />
          </>
        )}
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
          onSelect={async () => {
            try {
              await host.fs.showItemInFolder(fullPath);
            } catch (error) {
              mfToast.error('Couldn’t reveal “' + entry.name + '” in Finder', { description: errorMessage(error) });
            }
          }}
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
