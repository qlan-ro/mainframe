import { useBranchSessions } from './use-branch-sessions';
import { requestGitConfirm } from './git-confirm';
import { useBranchRefresh } from './use-branch-refresh';
import { MergePreview } from './MergePreview';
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
  /** Pass the bare trigger so Radix can forward its ref. */
  children?: React.ReactElement;
  /** Optional tooltip label for the trigger; wraps `DropdownMenuTrigger` in `Hint`. */
  triggerLabel?: string;
}

/** Focuses the dialog itself, so Enter cannot press the abort. */
function focusDialog(event: Event) {
  event.preventDefault();
  (event.currentTarget as HTMLElement).focus();
}

export function BranchPopover(props: BranchPopoverProps) {
  const { port, projectId, chatId, folder } = props;
  return <ScopedPopover key={JSON.stringify([port, projectId, chatId, folder])} {...props} />;
}

function ScopedPopover({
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
  const refresh = useBranchRefresh({ port, projectId, folder, chatId }, open, loadBranches);
  const [trial, setTrial] = useState<{ branch: string; files: string[] } | null>(null);
  const [other, setOther] = useState<string>();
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

  useEffect(() => {
    if ((open || other) && hasConflict) {
      onOpenChange(false);
      askedAgent.current = false;
      setConflictOpen(true);
    }
  }, [open, hasConflict, onOpenChange, other]);

  const closeMenu = useCallback(() => onOpenChange(false), [onOpenChange]);
  const sessionScope = useMemo(() => (folder ? { folder } : chatId), [folder, chatId]);
  const handleNewSession = useNewSessionAction(port, projectId, closeMenu, sessionScope);

  const handleCreate = useCallback(
    async (name: string, startPoint: string) => {
      if (!(await confirmSwitch(name))) return;
      await handleCreateBranch(name, startPoint);
      onBranchChanged?.();
      setDialog(null);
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
      const info = localBranches.find((branch) => branch.name === b);
      if (b === currentBranch && info?.ahead && info.behind && info.tracking) {
        closeMenu();
        rowActions.onMerge(info.tracking);
        return;
      }
      setOther(info?.tracking ?? b);
      void handlePull(b);
    },
    onPush: (b) => {
      void handlePush(b);
    },
    onMerge: (b) => {
      setOther(b);
      void handleMerge(b, (files) => setTrial({ branch: b, files })).then(() => onBranchChanged?.());
    },
    onRebase: (b) => {
      setOther(b);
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
            {...refresh}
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
        initialName={search}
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

      {trial && (
        <MergePreview
          {...trial}
          current={currentBranch}
          agentComposer={agentComposer}
          close={() => setTrial(null)}
          resolve={() => {
            setTrial(null);
            void handleMerge(trial.branch).then(() => onBranchChanged?.());
          }}
        />
      )}
      <Dialog
        open={conflictOpen}
        onOpenChange={(o) => {
          if (!o) {
            setOther(undefined);
            setConflictOpen(false);
          }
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
            current={currentBranch}
            other={other}
            onOpenFile={() => {
              setOther(undefined);
              setConflictOpen(false);
            }}
            conflictFiles={conflictFiles}
            activeOperation={branches?.activeOperation}
            onAskAgent={
              agentComposer &&
              (() => {
                agentComposer.put(conflictMessage(conflictFiles, branches?.activeOperation));
                askedAgent.current = true;
                setOther(undefined);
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
