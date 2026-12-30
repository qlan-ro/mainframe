'use client';

import { FieldMessage } from '@/components/ui/field-feedback';
import { StateRow } from '@/features/shared/StateRow';
import { useEffect, useState, type ReactElement } from 'react';
import { FolderOpen } from 'lucide-react';
import type { Chat, BranchInfo } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { MenuStrip } from '@/components/ui/menu-search';
import { TruncatedWithTooltip } from '@/components/ui/truncated-with-tooltip';
import { getGitBranches, getProjectWorktrees } from '@/lib/api/git';
import type { WorktreeEntry } from '@/lib/api/git';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useHost } from '@/lib/host';
import { useDaemonIsLocal } from '@/lib/daemon/use-daemon-is-local';
import { mfToast } from '@/lib/toast';
import { WorktreeMenu } from './WorktreeMenu';
import { ComposerHint } from '../composer-card-context';
import { useWorktreeMove } from './use-worktree-move';

// ---------------------------------------------------------------------------
// Active-info panel (chat already isolated into a worktree)
// ---------------------------------------------------------------------------

function ActiveInfo({ chat, branch, baseBranch }: { chat: Chat; branch?: string; baseBranch?: string }) {
  return (
    <div data-testid="composer-worktree-active-info">
      <MenuStrip>
        <span className="inline-block size-1.5 shrink-0 rounded-full bg-success" aria-hidden />
        Isolated in worktree
      </MenuStrip>
      <div className="grid grid-cols-[auto_1fr] items-start gap-x-3 gap-y-1 px-3.5 pt-3 text-meta/[1.45]">
        <span className="text-muted-foreground">Branch</span>
        <TruncatedWithTooltip
          text={branch ?? chat.branchName ?? '—'}
          className="font-mono text-xs text-foreground"
          contentClassName="break-all"
        />
        {baseBranch && (
          <>
            <span className="text-muted-foreground">From</span>
            <TruncatedWithTooltip
              text={baseBranch}
              className="font-mono text-xs text-foreground"
              contentClassName="break-all"
            />
          </>
        )}
        <span className="text-muted-foreground">Path</span>
        <TruncatedWithTooltip
          text={chat.worktreePath ?? ''}
          className="font-mono text-xs text-foreground"
          contentClassName="break-all"
        />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

const BUSY_NOTE = 'Available once the current response finishes — rebinding now would cut it off.';

function Note({ testId, children }: { testId: string; children: string }) {
  return (
    <p role="note" data-testid={testId} className="px-3.5 pt-1 text-meta text-muted-foreground">
      {children}
    </p>
  );
}

export interface WorktreePopoverProps {
  chat: Chat;
  branch?: string;
  baseBranch?: string;
  hasMessages: boolean;
  /** A turn is in flight; every rebind restarts the CLI, so all of them wait. */
  busy: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The whole path, over the trigger. */
  hint: string;
  /** The bare trigger element. */
  children: ReactElement;
}

/** Opens the worktree's folder, on the machine the daemon runs on. */
function OpenFolder({ path, onDone }: { path: string; onDone: () => void }) {
  const host = useHost();
  if (!useDaemonIsLocal()) return null;
  return (
    <Button
      variant="ghost"
      data-testid="composer-worktree-open-folder"
      className="mx-1.5 justify-start px-2"
      onClick={() => {
        onDone();
        host.fs.openPath(path).catch((error: unknown) =>
          mfToast.error('Couldn’t open the folder', {
            description: error instanceof Error ? error.message : String(error),
          }),
        );
      }}
    >
      <FolderOpen data-icon="inline-start" />
      Open folder
    </Button>
  );
}

interface DestinationsProps {
  port: number;
  chat: Chat;
  disabled: boolean;
  move: ReturnType<typeof useWorktreeMove>;
}

function useWorktrees(port: number, { projectId, id: chatId, worktreePath }: Chat) {
  const [data, setData] = useState<{ branches: BranchInfo[]; current: string; worktrees: WorktreeEntry[] }>();
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const retry = () => {
    setError(undefined);
    setAttempt((n) => n + 1);
  };
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      worktreePath ? null : getGitBranches(port, projectId, { chatId }),
      getProjectWorktrees(port, projectId, { chatId }),
    ])
      .then(([branches, trees]) => {
        if (cancelled) return;
        setData({
          branches: branches?.local ?? [],
          current: branches?.current ?? '',
          worktrees: trees.filter((tree) => tree.path !== worktreePath),
        });
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'The worker didn’t answer');
      });
    return () => {
      cancelled = true;
    };
  }, [port, projectId, chatId, worktreePath, attempt]);
  return { data, error, retry };
}

function Destinations({ port, chat, disabled, move }: DestinationsProps) {
  const { data, error, retry } = useWorktrees(port, chat);
  if (error)
    return (
      <div className="px-2">
        <StateRow
          state="failed"
          wrap
          message="Couldn’t load the worktrees"
          reason={error}
          onRetry={retry}
          testId="composer-worktree-retry"
        />
      </div>
    );
  if (!data)
    return (
      <div className="px-2">
        <StateRow state="loading" message="Loading the worktrees…" onRetry={retry} testId="composer-worktree-retry" />
      </div>
    );
  return (
    <WorktreeMenu {...data} disabled={disabled || move.submitting} onEnable={move.enable} onAttach={move.attach} />
  );
}

/** A cut-off path would take the focus on open, and its tooltip would cover the panel. */
function focusFirstButton(event: Event) {
  const button = event.currentTarget instanceof Element && event.currentTarget.querySelector('button');
  if (!button) return;
  event.preventDefault();
  button.focus();
}

export function WorktreePopover({
  chat,
  branch,
  baseBranch,
  hasMessages,
  busy,
  open,
  onOpenChange: setOpen,
  hint,
  children,
}: WorktreePopoverProps) {
  const port = useDaemonPort();
  const [apiError, setApiError] = useState<string | null>(null);
  const isIsolated = Boolean(chat.worktreePath);
  const move = useWorktreeMove({
    chat,
    setError: setApiError,
    onMoved: () => setOpen(false),
  });
  // The question takes the focus, which would close the form under it and drop what was typed.
  const changeOpen = (next: boolean) => {
    if (move.asking.current) return;
    if (next) setApiError(null);
    setOpen(next);
  };

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <ComposerHint label={hint}>
        <PopoverTrigger asChild>{children}</PopoverTrigger>
      </ComposerHint>

      <PopoverContent
        data-testid="composer-worktree-popover"
        align="start"
        side="top"
        sideOffset={6}
        className="w-78 gap-2 p-0"
        onOpenAutoFocus={isIsolated ? focusFirstButton : undefined}
      >
        {chat.worktreePath && (
          <>
            <ActiveInfo chat={chat} branch={branch} baseBranch={baseBranch} />
            <OpenFolder path={chat.worktreePath} onDone={() => setOpen(false)} />
          </>
        )}
        {isIsolated ? (
          <div className="mt-2 px-3.5 text-body font-semibold text-foreground">Move to another worktree</div>
        ) : (
          <MenuStrip>Move to a worktree</MenuStrip>
        )}
        {busy ? (
          <Note testId="composer-worktree-busy">{BUSY_NOTE}</Note>
        ) : (
          hasMessages &&
          !isIsolated && (
            <Note testId="composer-worktree-mid-session-warning">Session will pause and resume in the worktree.</Note>
          )
        )}
        {apiError && (
          <div className="px-3.5">
            <FieldMessage error={apiError} />
          </div>
        )}
        {open && (
          <div className="flex min-h-0 flex-col px-1.5 pb-1.5">
            <Destinations
              key={JSON.stringify([port, chat.projectId, chat.id, chat.worktreePath])}
              port={port}
              chat={chat}
              disabled={busy}
              move={move}
            />
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
