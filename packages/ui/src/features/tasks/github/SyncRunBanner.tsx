/**
 * SyncRunBanner — what the last run did, above the Tasks board's filter bar.
 *
 * A run that overwrote nothing needs no words: the repo's button says when it was.
 */
import React from 'react';
import { CircleDot, TriangleAlert, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useGitHubSyncStore } from './use-github-sync-store';

const plural = (count: number, word: string): string => `${count} ${count === 1 ? word : `${word}s`}`;

export function SyncRunBanner(): React.ReactElement | null {
  const { lastRun, bannerDismissed, openDialog, dismissBanner } = useGitHubSyncStore();
  if (lastRun === null || bannerDismissed) return null;

  const failed = lastRun.failure !== null;
  if (!failed && lastRun.overwrites === 0) return null;
  const counts = `${plural(lastRun.pairsReconciled, 'pair')} synced · ${plural(lastRun.overwrites, 'field')} overwritten`;

  return (
    <div
      data-testid="tasks-github-banner"
      className={cn(
        'flex shrink-0 items-start gap-2 border-b px-4 py-2',
        failed ? 'border-warning-border bg-warning-tint' : 'border-border bg-card',
      )}
    >
      {failed ? (
        <TriangleAlert size={12} className="mt-0.5 shrink-0 text-warning" aria-hidden />
      ) : (
        <CircleDot size={12} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden />
      )}

      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-foreground">{counts}</span>
          {lastRun.overwrites > 0 && (
            <button
              data-testid="tasks-github-banner-report"
              type="button"
              onClick={() => openDialog({ kind: 'report' })}
              className="text-xs font-medium text-accent-ink underline-offset-2 transition-colors hover:underline"
            >
              View report
            </button>
          )}
        </div>
        {failed && <span className="text-xs text-muted-foreground">{lastRun.failure?.message}</span>}
      </div>

      <button
        data-testid="tasks-github-banner-dismiss"
        type="button"
        onClick={dismissBanner}
        aria-label="Dismiss"
        className="shrink-0 rounded p-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      >
        <X size={12} aria-hidden />
      </button>
    </div>
  );
}
