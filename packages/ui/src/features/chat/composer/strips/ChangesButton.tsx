'use client';

/** The session's uncommitted changes at the end of the bottom strip (K8). Hidden when there are none. */
import { useState } from 'react';
import { Diff, FileText } from 'lucide-react';
import { FadeLabel } from '@/components/ui/fade-label';
import { MENU_ITEM, MENU_LABEL, MENU_SEPARATOR } from '@/components/ui/menu-item';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { toChangesSummary, useWorkingChanges } from '@/features/review/use-working-changes';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { ComposerHint } from '../composer-card-context';
import { BOTTOM_STRIP_BUTTON } from './strip-chrome';

const SHOWN_FILES = 8;

function Count({ additions, deletions, className }: { additions?: number; deletions?: number; className?: string }) {
  return (
    <span className={cn('flex shrink-0 gap-1.5 font-medium tabular-nums', className)}>
      {additions != null && <span className="text-success">+{additions}</span>}
      {deletions != null && <span className="text-red">−{deletions}</span>}
    </span>
  );
}

export function ChangesButton({ port, projectId, chatId }: { port: number; projectId: string; chatId: string }) {
  const [open, setOpen] = useState(false);
  const changes = useWorkingChanges({ port, projectId, chatId, draftFolder: undefined, withBranch: false });
  const summary = toChangesSummary(changes);
  // Pending and error both mean "unknown": the part waits rather than guessing.
  if (changes.pending || changes.error || summary.fileCount === 0) return null;

  const suffix = summary.fileCount === 1 ? '' : 's';
  const files = `${summary.fileCount} changed file${suffix}`;
  const shown = changes.files.slice(0, SHOWN_FILES);
  const shortPaths = shown.map(({ path }) => path.split(/[\\/]/).slice(-2).join('/'));
  const labels = shortPaths.map((path, index) =>
    shortPaths.filter((other) => path === other).length > 1 ? (shown[index]?.path ?? path) : path,
  );
  const rest = changes.files.length - SHOWN_FILES;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <ComposerHint label={files}>
        <PopoverTrigger asChild>
          <button
            type="button"
            data-testid="composer-changes"
            aria-label={`Changes: ${files}`}
            className={cn(BOTTOM_STRIP_BUTTON, 'ml-auto shrink-0', open && 'bg-chrome-press hover:bg-chrome-press')}
          >
            {summary.additions == null && summary.deletions == null ? files : <Count {...summary} />}
          </button>
        </PopoverTrigger>
      </ComposerHint>
      <PopoverContent
        data-testid="composer-changes-popover"
        align="start"
        side="top"
        sideOffset={6}
        className="w-85 gap-0 p-1"
      >
        <span className={MENU_LABEL}>
          Changes · {summary.fileCount} file{suffix}
        </span>
        <div className="flex max-h-60 flex-col overflow-y-auto">
          {shown.map((file, index) => (
            <div key={file.path} className="flex min-h-7 min-w-0 items-center gap-2.5 px-2.5 py-[7px]">
              <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              <FadeLabel className="flex-1 font-mono text-small/[20px]" title={file.path}>
                {labels[index] !== file.path && <span className="sr-only">{file.path}</span>}
                <bdi aria-hidden={labels[index] !== file.path || undefined}>{labels[index]}</bdi>
              </FadeLabel>
              <Count
                additions={file.additions}
                deletions={file.deletions}
                className="gap-2 font-mono text-meta/[1.45] font-normal"
              />
            </div>
          ))}
          {rest > 0 && <span className="px-2.5 py-1 text-meta/[1.45] text-muted-foreground">and {rest} more</span>}
        </div>
        <div className={MENU_SEPARATOR} />
        <button
          type="button"
          data-testid="composer-changes-open-diff"
          className={MENU_ITEM}
          onClick={() => {
            setOpen(false);
            emitSurfaceIntent({ type: 'open-review' });
          }}
        >
          <Diff aria-hidden />
          <span>Open diff</span>
        </button>
      </PopoverContent>
    </Popover>
  );
}
