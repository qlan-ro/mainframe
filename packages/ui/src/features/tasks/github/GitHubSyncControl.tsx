/**
 * GitHubSyncControl — the link/sync control in the Tasks board's filter bar.
 *
 * Unlinked it is an outline button; linked it is a connected pill that IS the
 * sync menu (there is no separate sync button). `CircleDot` is GitHub's own
 * open-issue glyph and the icon for this feature everywhere — lucide ships no
 * GitHub brand mark, and a hand-rolled one is not worth the drift.
 */
import { askBeside } from '@/features/settings/panes/shared/ask-beside';
import React from 'react';
import { ChevronDown, CircleDot, Download, FileText, KeyRound, RefreshCw, Unlink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useNow } from '@/lib/use-now';
import { syncedAgo } from './sync-format';
import { runOrToast } from './run-or-toast';
import { UnlinkRepoConfirm } from './UnlinkRepoConfirm';
import { useGitHubSyncStore } from './use-github-sync-store';

const ITEM_ICON = 'size-3.5 shrink-0 text-muted-foreground';
const RUN_CHECK_MS = 3000;

function useRunCheck(running: boolean, checkRun: () => Promise<void>): void {
  React.useEffect(() => {
    if (!running) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      timer = setTimeout(async () => {
        await checkRun();
        if (active) schedule();
      }, RUN_CHECK_MS);
    };
    schedule();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [running, checkRun]);
}

function LinkButton({ onClick }: { onClick: () => void }): React.ReactElement {
  return (
    <Button data-testid="tasks-github-link" variant="outline" size="sm" onClick={onClick}>
      <CircleDot aria-hidden />
      Link GitHub repo
    </Button>
  );
}

export function GitHubSyncControl(): React.ReactElement {
  const { link, running, lastRun, openDialog, sync, checkRun } = useGitHubSyncStore();
  const [unlinking, setUnlinking] = React.useState<HTMLElement>();
  const now = useNow();
  useRunCheck(running, checkRun);

  if (link === null) return <LinkButton onClick={() => openDialog({ kind: 'link' })} />;

  const state = running ? 'syncing…' : syncedAgo(link.lastSyncedAt, now);
  return (
    <>
      <DropdownMenu>
        <Hint label={running ? 'A sync run is in progress' : `GitHub sync options · ${state}`}>
          <DropdownMenuTrigger asChild>
            <button
              data-testid="tasks-github-pill"
              type="button"
              className="inline-flex h-[28px] shrink-0 items-center gap-1.5 rounded-full border-[0.5px] border-success/40 bg-success-tint pl-2.5 pr-1.5 transition-colors hover:border-success/60"
            >
              <span className="size-1.5 shrink-0 rounded-full bg-success" aria-hidden />
              <span className="text-xs text-foreground">{`${link.owner}/${link.repo}`}</span>
              <span className="text-xs text-muted-foreground @max-[52rem]/view-header:hidden" aria-hidden>
                ·
              </span>
              <span className="text-xs text-muted-foreground @max-[52rem]/view-header:sr-only">{state}</span>
              <ChevronDown size={11} className="shrink-0 text-muted-foreground" aria-hidden />
            </button>
          </DropdownMenuTrigger>
        </Hint>

        <DropdownMenuContent align="end" sideOffset={6} className="w-52">
          <DropdownMenuItem
            data-testid="tasks-github-menu-sync"
            disabledReason={running ? 'A sync is running' : undefined}
            onSelect={() => void runOrToast('Sync failed', sync)}
          >
            <RefreshCw className={ITEM_ICON} aria-hidden />
            Sync now
          </DropdownMenuItem>

          <DropdownMenuItem data-testid="tasks-github-menu-import" onSelect={() => openDialog({ kind: 'import' })}>
            <Download className={ITEM_ICON} aria-hidden />
            Import issues…
          </DropdownMenuItem>

          <DropdownMenuItem
            data-testid="tasks-github-menu-report"
            disabledReason={lastRun === null ? 'Nothing has synced yet' : undefined}
            onSelect={() => openDialog({ kind: 'report' })}
          >
            <FileText className={ITEM_ICON} aria-hidden />
            Last sync report
          </DropdownMenuItem>

          <DropdownMenuItem data-testid="tasks-github-menu-token" onSelect={() => openDialog({ kind: 'token' })}>
            <KeyRound className={ITEM_ICON} aria-hidden />
            Update GitHub token…
          </DropdownMenuItem>

          <DropdownMenuSeparator />

          <DropdownMenuItem
            data-testid="tasks-github-menu-unlink"
            variant="destructive"
            onSelect={(event) => setUnlinking(askBeside(event))}
          >
            <Unlink className="size-3.5 shrink-0" aria-hidden />
            Unlink repo…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {unlinking && <UnlinkRepoConfirm anchor={unlinking} onDone={() => setUnlinking(undefined)} />}
    </>
  );
}
