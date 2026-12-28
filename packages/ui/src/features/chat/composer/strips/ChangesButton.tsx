'use client';

/** The session's uncommitted changes at the end of the bottom strip (K8). Hidden when there are none. */
import { useRef } from 'react';
import { cn } from '@/lib/utils';
import { toChangesSummary, useWorkingChanges } from '@/features/review/use-working-changes';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { ComposerHint } from '../composer-card-context';
import { BOTTOM_STRIP_BUTTON } from './strip-chrome';

function Count({ additions, deletions, className }: { additions?: number; deletions?: number; className?: string }) {
  return (
    <span className={cn('flex shrink-0 gap-1.5 font-medium tabular-nums', className)}>
      {additions != null && <span className="text-success">+{additions}</span>}
      {deletions != null && <span className="text-red">−{deletions}</span>}
    </span>
  );
}

export function ChangesButton({ port, projectId, chatId }: { port: number; projectId: string; chatId: string }) {
  const visibleLabel = useRef<HTMLSpanElement>(null);
  const changes = useWorkingChanges({ port, projectId, chatId, draftFolder: undefined, withBranch: false });
  const summary = toChangesSummary(changes);
  // Pending and error both mean "unknown": the part waits rather than guessing.
  if (changes.pending || changes.error || summary.fileCount === 0) return null;

  const suffix = summary.fileCount === 1 ? '' : 's';
  const label = `Review ${summary.fileCount} file${suffix}`;
  const counted = summary.additions != null || summary.deletions != null;
  return (
    <ComposerHint shortcut="app.review" label={label} visibleLabel={visibleLabel}>
      <button
        type="button"
        data-testid="composer-changes"
        aria-label={label}
        className={cn(BOTTOM_STRIP_BUTTON, 'ml-auto shrink-0')}
        onClick={() => emitSurfaceIntent({ type: 'open-review' })}
      >
        <span ref={visibleLabel} className={cn(counted && '@max-[421px]/composer:hidden')}>
          {label}
        </span>
        {counted && <Count {...summary} />}
      </button>
    </ComposerHint>
  );
}
