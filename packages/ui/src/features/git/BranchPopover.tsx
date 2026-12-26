import { useBranchSessions } from './use-branch-sessions';
import { requestGitConfirm } from './git-confirm';
import { useBranchRefresh } from './use-branch-refresh';
import { MergePreview } from './MergePreview';
import React, { useCallback, useEffect, useState } from 'react';
import type { ConflictFile } from '@qlan-ro/mainframe-types';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Hint } from '@/components/ui/hint';
import { useBranchActions } from './use-branch-actions';
import { useBranchDialog } from './use-branch-dialog';
import { useMenuView } from './use-menu-view';
import { newBranchRefusal } from './new-branch-refusal';
import { useNewSessionAction } from './use-new-session-action';
import { BranchListView } from './BranchListView';
import { ConflictDialog } from './ConflictDialog';
import { NewBranchDialog } from './NewBranchDialog';
import { RenameBranchDialog } from './RenameBranchDialog';
import type { BranchRowActions } from './BranchSubmenu';

export interface BranchPopoverProps {
  port: number;
  projectId: string;
  chatId?: string;
  folder?: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onBranchChanged?: () => void;
  /** Asked before the folder switches, in place of the menu's own question: false leaves it as it is. */
  mayCheckout?: (branch: string) => Promise<boolean>;
  /** The composer of the open session that works in this folder. Absent when there is none. */
  agentComposer?: { put: (text: string) => void; focus: () => void };
  /** Pass the bare trigger so Radix can forward its ref. */
  children?: React.ReactElement;
  /** Optional tooltip label for the trigger; wraps `DropdownMenuTrigger` in `Hint`. */
  triggerLabel?: string;
}

function confirmSwitch(branch: string, [first, ...rest]: string[]) {
  const [who, whose, they] = rest.length
    ? [`“${first}” and ${rest.length} more are`, 'Their', 'they work']
    : [`“${first}” is`, 'Its', 'it works'];
  return requestGitConfirm({
    title: `Switch to ${branch}?`,
    body: `${who} working in this folder. ${whose} files will change while ${they}.`,
    confirmLabel: 'Switch',
  });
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
  mayCheckout,
  agentComposer,
  children,
  triggerLabel,
}: BranchPopoverProps) {
  const menu = useMenuView(open);
  const {
    branches,
    conflictFiles,
    busy,
    loadBranches,
    handleCheckout,
    handlePull,
    handlePush,
    rejection,
    handleMerge,
    handleRebase,
    handleRename,
    handleDelete,
    handleDeleteWorktree,
    handleAbort,
    handleCreateBranch,
  } = useBranchActions({ port, projectId, chatId, folder, menu });

  const sessions = useBranchSessions({ port, projectId, chatId, folder });
  const refresh = useBranchRefresh({ port, projectId, folder, chatId }, open, loadBranches);
  const [trial, setTrial] = useState<{ branch: string; files: ConflictFile[] } | null>(null);
  const [started, setStarted] = useState(false);
  const { working } = sessions;
  // One question, the caller's own when it has one. Without a question the checkout starts at once: a send waits for it.
  const maySwitch = mayCheckout ?? (working.length ? (branch: string) => confirmSwitch(branch, working) : undefined);

  const { dialog, setDialog, submit } = useBranchDialog();
  const [conflictOpen, setConflictOpen] = useState(false);
  const [search, setSearch] = useState('');

  const hasConflict = conflictFiles.length > 0 || !!branches?.activeOperation;

  // Reset search on open.
  useEffect(() => {
    if (open) setSearch('');
  }, [open]);

  useEffect(() => {
    if ((open || started) && hasConflict) {
      onOpenChange(false);
      setConflictOpen(true);
    }
  }, [open, hasConflict, onOpenChange, started]);

  const closeConflicts = useCallback(() => {
    setStarted(false);
    setConflictOpen(false);
  }, []);

  const closeMenu = useCallback(() => onOpenChange(false), [onOpenChange]);
  const handleNewSession = useNewSessionAction(port, projectId, closeMenu);

  const handleCreate = useCallback(
    async (name: string, startPoint: string) => {
      if (maySwitch && !(await maySwitch(name))) return;
      const create = () => handleCreateBranch(name, startPoint).then(() => onBranchChanged?.());
      await submit(`Couldn’t create ${name}`, create, (message) => newBranchRefusal(message, startPoint));
    },
    [handleCreateBranch, onBranchChanged, maySwitch, submit],
  );

  const handleRenameSubmit = useCallback(
    (target: string, next: string) =>
      submit(`Couldn’t rename ${target}`, () => handleRename(target, next).then(() => onBranchChanged?.())),
    [handleRename, onBranchChanged, submit],
  );

  const currentBranch = branches?.current ?? '';
  const localBranches = branches?.local ?? [];
  const remoteNames = branches?.remote ?? [];

  const rowActions: BranchRowActions = {
    sessions,
    onCheckout: async (b) => {
      if (maySwitch && !(await maySwitch(b))) return;
      if (await handleCheckout(b)) onBranchChanged?.();
    },
    onPull: (b) => {
      const info = localBranches.find((branch) => branch.name === b);
      if (b === currentBranch && info?.ahead && info.behind && info.tracking) {
        closeMenu();
        rowActions.onMerge(info.tracking);
        return;
      }
      setStarted(true);
      void handlePull(b);
    },
    onPush: (b) => {
      void handlePush(b);
    },
    onMerge: (b) => {
      setStarted(true);
      void handleMerge(b, (files) => setTrial({ branch: b, files })).then(() => onBranchChanged?.());
    },
    onRebase: (b) => {
      setStarted(true);
      void handleRebase(b).then(() => onBranchChanged?.());
    },
    onRename: (b) => setDialog({ kind: 'rename', target: b }),
    onDelete: (b, isRemote, row) => {
      void handleDelete(b, isRemote, row).then(() => onBranchChanged?.());
    },
    onNewBranchFrom: (b) => setDialog({ kind: 'new-branch', startFrom: b }),
    onNewSession: handleNewSession,
    onDeleteWorktree: (dirName, path, branchName, row) => {
      void handleDeleteWorktree(dirName, path, branchName, row);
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
            rejection={rejection}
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
        sessionsHere={sessions.here}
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
        onSubmit={async (next) => {
          if (dialog?.kind === 'rename') await handleRenameSubmit(dialog.target, next);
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
      <ConflictDialog
        open={conflictOpen}
        close={closeConflicts}
        branches={branches}
        conflictFiles={conflictFiles}
        agentComposer={agentComposer}
        onAbort={handleAbort}
      />
    </>
  );
}
