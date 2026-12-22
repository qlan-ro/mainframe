/**
 * Right-click menu for a session row: pin, rename, tags, archive, copy id.
 *
 * Wraps its child — the row is the trigger — so the whole row area responds,
 * including the parts the hover actions overlay.
 */
import type { ReactNode } from 'react';
import {
  ArchiveIcon,
  CopyIcon,
  MessageSquarePlus,
  PanelRight,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  Split,
  TagIcon,
} from 'lucide-react';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { Hint } from '@/components/ui/hint';
import type { ForkAvailability } from './view-model/fork-availability';

import { ShareBranchItem } from '../branch-view/ShareBranch';
import { MoveSessionItem, type MoveRequest } from '../session-moves/MoveDialog';

interface SessionContextMenuProps {
  branch?: { localId: string; chatId: string };
  /** An ordinary project session that can continue on another worker (J43). */
  move?: MoveRequest;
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
  onOpenBeside: () => void;
  forkAvailability: ForkAvailability;
  onFork: () => void;
  /**
   * True for a real, non-archived, non-side-chat row (todo #344) — a draft has
   * no chat id to attach a side chat to, an archived parent 409s the daemon
   * open route, and a side chat can't itself get a side chat (no nesting).
   */
  canOpenSideChat: boolean;
  onOpenSideChat: () => void;
  vendorSessionId?: string;
  children: ReactNode;
}

export function SessionContextMenu({
  branch,
  move,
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
  canOpenSideChat,
  onOpenSideChat,
  vendorSessionId,
  children,
}: SessionContextMenuProps) {
  function handleCopyId() {
    if (vendorSessionId != null) void navigator.clipboard.writeText(vendorSessionId);
  }

  return (
    <ContextMenu onOpenChange={onOpenChange}>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent
        className="w-44"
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
        {branch && <ShareBranchItem chatId={branch.chatId} />}
        {move && <MoveSessionItem {...move} />}
        <ContextMenuItem data-testid="sessions-ctx-open-workspace" onSelect={onOpenBeside}>
          <PanelRight />
          Open in Workspace
        </ContextMenuItem>
        {forkAvailability.enabled ? (
          <ContextMenuItem data-testid="sessions-ctx-fork" onSelect={onFork}>
            <Split className="rotate-90" />
            Fork
          </ContextMenuItem>
        ) : (
          // A disabled item carries `data-disabled:pointer-events-none`, so the
          // Hint has to wrap the whole item (RunningHint's established idiom) —
          // triggering on the item itself would never fire.
          <Hint label={forkAvailability.reason}>
            <span className="flex">
              <ContextMenuItem data-testid="sessions-ctx-fork" disabled>
                <Split className="rotate-90" />
                Fork
              </ContextMenuItem>
            </span>
          </Hint>
        )}
        {canOpenSideChat && (
          <ContextMenuItem data-testid="sessions-ctx-side-chat" onSelect={onOpenSideChat}>
            <MessageSquarePlus />
            Open Side Chat
          </ContextMenuItem>
        )}
        <ContextMenuSeparator />
        <ContextMenuItem data-testid="sessions-ctx-archive" onSelect={onArchive}>
          <ArchiveIcon />
          {temporary ? 'Discard' : 'Archive'}
        </ContextMenuItem>
        {vendorSessionId != null && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem data-testid="sessions-ctx-copy-id" onSelect={handleCopyId}>
              <CopyIcon />
              Copy Session ID
            </ContextMenuItem>
          </>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}
