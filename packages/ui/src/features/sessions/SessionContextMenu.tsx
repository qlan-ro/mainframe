import type { ReactNode } from 'react';
import {
  ArchiveIcon,
  CopyIcon,
  PanelRight,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  Split,
  TagIcon,
  Trash2Icon,
} from 'lucide-react';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';

import { copySessionId } from '@/lib/clipboard/copy-session-id';
import type { ForkAvailability } from './view-model/fork-availability';

interface SessionContextMenuProps {
  pinned: boolean;
  /** Hides Pin/Tags (the daemon 409s them) and relabels Archive as Discard (todo #346). */
  temporary: boolean;
  /** The row suppresses its hover card while the menu is up. */
  onOpenChange?: (open: boolean) => void;
  onPin: () => void;
  onUnpin: () => void;
  onRename: () => void;
  /**
   * Called when the menu closes after Rename was chosen. Return true to keep
   * the menu from handing focus back to the trigger (the rename input owns it).
   */
  onCloseAutoFocus?: () => boolean;
  onTags: () => void;
  onArchive: () => void;
  onOpenBeside?: () => void;
  forkAvailability: ForkAvailability;
  onFork: () => void;
  extra?: ReactNode;
  /** Given only where the menu is the open session's own; the sidebar's rows leave copying to search. */
  vendorSessionId?: string;
  children: ReactNode;
}

export function SessionContextMenu({
  pinned,
  temporary,
  onOpenChange,
  onPin,
  onUnpin,
  onRename,
  onCloseAutoFocus,
  onTags,
  onArchive,
  onOpenBeside,
  forkAvailability,
  onFork,
  extra,
  vendorSessionId,
  children,
}: SessionContextMenuProps) {
  return (
    <ContextMenu onOpenChange={onOpenChange}>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent
        className="w-56"
        onCloseAutoFocus={(e) => {
          if (onCloseAutoFocus?.()) e.preventDefault();
        }}
      >
        {!temporary && (
          <ContextMenuItem data-testid="sessions-ctx-pin" onSelect={pinned ? onUnpin : onPin}>
            {pinned ? <PinOffIcon /> : <PinIcon />}
            {pinned ? 'Unpin' : 'Pin'}
          </ContextMenuItem>
        )}
        <ContextMenuItem data-testid="sessions-ctx-rename" onSelect={onRename}>
          <PencilIcon />
          Rename
        </ContextMenuItem>
        {!temporary && (
          <ContextMenuItem data-testid="sessions-ctx-tags" onSelect={onTags}>
            <TagIcon />
            Tags
          </ContextMenuItem>
        )}
        <ContextMenuSeparator />
        {onOpenBeside && (
          <ContextMenuItem data-testid="sessions-ctx-open-workspace" onSelect={onOpenBeside}>
            <PanelRight />
            Open in Workspace
          </ContextMenuItem>
        )}
        <ContextMenuItem data-testid="sessions-ctx-fork" disabled={!forkAvailability.enabled} onSelect={onFork}>
          <Split className="rotate-90" />
          <span>
            Fork{!forkAvailability.enabled && <span className="block text-xs">{forkAvailability.reason}</span>}
          </span>
        </ContextMenuItem>
        {extra}
        <ContextMenuSeparator />
        <ContextMenuItem data-testid="sessions-ctx-archive" onSelect={onArchive}>
          {temporary ? <Trash2Icon /> : <ArchiveIcon />}
          {temporary ? 'Discard' : 'Archive'}
        </ContextMenuItem>
        {vendorSessionId && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem data-testid="sessions-ctx-copy-id" onSelect={() => void copySessionId(vendorSessionId)}>
              <CopyIcon />
              Copy Session ID
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}
