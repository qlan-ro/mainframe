import { useBranchSessions } from './use-branch-sessions';
import { requestGitConfirm } from './git-confirm';
import { gitFetch } from '@/lib/api/git';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Hint } from '@/components/ui/hint';
import { useBranchActions } from './use-branch-actions';
import { useNewSessionAction } from './use-new-session-action';
import { BranchListView } from './BranchListView';
import { ConflictView, conflictTitle } from './ConflictView';
import { conflictMessage } from './conflict-message';
import { NewBranchDialog } from './NewBranchDialog';
import { RenameBranchDialog } from './RenameBranchDialog';
import type { BranchRowActions } from './BranchSubmenu';

type DialogState = { kind: 'new-branch'; startFrom?: string } | { kind: 'rename'; target: string } | null;

export interface BranchPopoverProps {
  port: number;
  projectId: string;
  chatId?: string;
  folder?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onBranchChanged?: () => void;
  /** The composer of the open session that works in this folder. Absent when there is none. */
  agentComposer?: { put: (text: string) => void; focus: () => void };
  /** Bare trigger element — do NOT pre-wrap in `Hint` (see file header). */
  children?: React.ReactElement;
  /** Optional tooltip label for the trigger; wraps `DropdownMenuTrigger` in `Hint`. */
  triggerLabel?: string;
}

/** Focuses the dialog itself, so Enter cannot press the abort. */
function focusDialog(event: Event) {
  event.preventDefault();
  (event.currentTarget as HTMLElement).focus();
}

export function BranchPopover({
  port,
  projectId,
  chatId,
  folder,
  open,
  onOpenChange,
  onBranchChanged,
  agentComposer,
  children,
  triggerLabel,
}: BranchPopoverProps) {
  const {
    branches,
    conflictFiles,
    busy,
    busyAction,
    loadBranches,
    handleCheckout,
    handlePull,
    handlePush,
    handleMerge,
    handleRebase,
    handleRename,
    handleDelete,
    handleDeleteWorktree,
    handleAbort,
    handleCreateBranch,
  } = useBranchActions({ port, projectId, chatId, folder });

  const sessions = useBranchSessions({ port, projectId, chatId, folder });
  const [check, setCheck] = useState<'checking' | 'failed' | 'ready'>('checking');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!open) return;
    let stale = false;
    setCheck('checking');
    const local = window.setTimeout(() => void loadBranches(), 250);
    async function refresh() {
      let failed = false;
      try {
        await gitFetch(port, projectId, undefined, folder ? { folder } : chatId);
      } catch {
        failed = true;
      }
      window.clearTimeout(local);
      if (stale) return;
      await loadBranches();
      if (!stale) setCheck(failed ? 'failed' : 'ready');
    }
    void refresh();
    return () => {
      stale = true;
      window.clearTimeout(local);
    };
  }, [open, attempt, port, projectId, folder, chatId, loadBranches]);

  const confirmSwitch = useCallback(
    async (branch: string) =>
      !sessions.working ||
      requestGitConfirm({
        title: `Switch to ${branch}?`,
        body: 'An agent is working in this folder. Switching changes the files it is using.',
        confirmLabel: 'Switch branch',
      }),
    [sessions.working],
  );

  const [dialog, setDialog] = useState<DialogState>(null);
  const [conflictOpen, setConflictOpen] = useState(false);
  const askedAgent = useRef(false);
  const [search, setSearch] = useState('');

  const hasConflict = conflictFiles.length > 0 || !!branches?.activeOperation;

  // Reset search on open.
  useEffect(() => {
    if (open) setSearch('');
  }, [open]);

  // An active merge/rebase replaces the menu with the conflict dialog — both
  // on open and live, if the status flips while the menu is up.
  useEffect(() => {
    if (open && hasConflict) {
      onOpenChange(false);
      askedAgent.current = false;
      setConflictOpen(true);
    }
  }, [open, hasConflict, onOpenChange]);

  const closeMenu = useCallback(() => onOpenChange(false), [onOpenChange]);
  const sessionScope = useMemo(() => (folder ? { folder } : chatId), [folder, chatId]);
  const handleNewSession = useNewSessionAction(port, projectId, closeMenu, sessionScope);

  const handleCreate = useCallback(
    async (name: string, startPoint: string) => {
      if (!(await confirmSwitch(name))) return;
      const ok = await handleCreateBranch(name, startPoint);
      if (ok) {
        onBranchChanged?.();
        setDialog(null);
      }
    },
    [handleCreateBranch, onBranchChanged, confirmSwitch],
  );

  const handleRenameSubmit = useCallback(
    (target: string, next: string) => {
      void handleRename(target, next).then((ok) => {
        if (ok) {
          onBranchChanged?.();
          setDialog(null);
        }
      });
    },
    [handleRename, onBranchChanged],
  );

  const currentBranch = branches?.current ?? '';
  const localBranches = branches?.local ?? [];
  const remoteNames = branches?.remote ?? [];

  const rowActions: BranchRowActions = {
    sessions,
    onCheckout: async (b) => {
      if (sessions.working && !(await confirmSwitch(b))) return;
      if (await handleCheckout(b)) onBranchChanged?.();
    },
    onPull: (b) => {
      void handlePull(b);
    },
    onPush: (b) => {
      void handlePush(b);
    },
    onMerge: (b) => {
      void handleMerge(b).then(() => onBranchChanged?.());
    },
    onRebase: (b) => {
      void handleRebase(b).then(() => onBranchChanged?.());
    },
    onRename: (b) => setDialog({ kind: 'rename', target: b }),
    onDelete: (b, isRemote) => {
      void handleDelete(b, isRemote).then(() => onBranchChanged?.());
    },
    onNewBranchFrom: (b) => setDialog({ kind: 'new-branch', startFrom: b }),
    onNewSession: handleNewSession,
    onDeleteWorktree: (dirName, path, branchName) => {
      void handleDeleteWorktree(dirName, path, branchName);
    },
    busy,
  };

  const trigger = children ? <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger> : null;

  return (
    <>
      <DropdownMenu open={open} onOpenChange={onOpenChange}>
        {trigger && (triggerLabel ? <Hint label={triggerLabel}>{trigger}</Hint> : trigger)}
        <DropdownMenuContent
          data-testid="git-branch-popover"
          className="w-[300px]"
          align="start"
          side="bottom"
          sideOffset={4}
        >
          <BranchListView
            local={localBranches}
            remote={remoteNames}
            currentBranch={currentBranch}
            search={search}
            onSearch={setSearch}
            onNewBranch={() => setDialog({ kind: 'new-branch' })}
            actions={rowActions}
            checking={check === 'checking'}
            failed={check === 'failed'}
            retry={() => setAttempt((n) => n + 1)}
          />
        </DropdownMenuContent>
      </DropdownMenu>

      <NewBranchDialog
        open={dialog?.kind === 'new-branch'}
        onOpenChange={(o) => {
          if (!o) setDialog(null);
        }}
        localBranches={localBranches.map((b) => b.name)}
        remoteBranches={remoteNames}
        currentBranch={currentBranch}
        startFrom={dialog?.kind === 'new-branch' ? dialog.startFrom : undefined}
        onCreate={handleCreate}
      />

      <RenameBranchDialog
        open={dialog?.kind === 'rename'}
        onOpenChange={(o) => {
          if (!o) setDialog(null);
        }}
        target={dialog?.kind === 'rename' ? dialog.target : ''}
        onSubmit={(next) => {
          if (dialog?.kind === 'rename') handleRenameSubmit(dialog.target, next);
        }}
        busy={busy}
      />

      <Dialog
        open={conflictOpen}
        onOpenChange={(o) => {
          if (!o) setConflictOpen(false);
        }}
      >
        <DialogContent
          className="gap-0 p-0 sm:max-w-sm"
          closeButtonClassName="top-1"
          onOpenAutoFocus={focusDialog}
          onCloseAutoFocus={(event) => {
            if (!askedAgent.current) return;
            event.preventDefault();
            agentComposer?.focus();
          }}
        >
          <DialogTitle className="sr-only">
            {conflictTitle(conflictFiles.length > 0, branches?.activeOperation)}
          </DialogTitle>
          <DialogDescription className="sr-only">Resolve or abort the git operation in progress.</DialogDescription>
          <ConflictView
            conflictFiles={conflictFiles}
            activeOperation={branches?.activeOperation}
            onAskAgent={
              agentComposer &&
              (() => {
                agentComposer.put(conflictMessage(conflictFiles, branches?.activeOperation));
                askedAgent.current = true;
                setConflictOpen(false);
              })
            }
            onAbort={() => {
              void handleAbort().then((ok) => {
                if (ok) setConflictOpen(false);
              });
            }}
            aborting={busyAction === 'abort'}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
