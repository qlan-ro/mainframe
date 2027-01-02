import type { MouseEvent, ReactNode } from 'react';
import { ArchiveIcon, PinIcon, PinOffIcon, Trash2Icon } from 'lucide-react';
import { Hint } from '@/components/ui/hint';
import { onFirstClick } from '@/lib/first-click';
import { cn } from '@/lib/utils';

interface RowHoverActionsProps {
  pinned: boolean;
  /** Temporary rows hide Pin/Tags (the daemon 409s them) and relabel Archive as Discard (todo #346). */
  temporary: boolean;
  onPin: () => void;
  onUnpin: () => void;
  onArchive: () => void;
}

/** The row itself is the select target, so every action has to swallow its click. */
const stop = (fn: () => void) => (e: MouseEvent) => {
  e.stopPropagation();
  e.preventDefault();
  onFirstClick(fn)(e);
};

function ActionGlyph({
  label,
  testId,
  className,
  onClick,
  children,
}: {
  label: string;
  testId: string;
  className?: string;
  onClick: (e: MouseEvent<HTMLSpanElement>) => void;
  children: ReactNode;
}) {
  return (
    <Hint label={label}>
      <span
        role="button"
        aria-label={label}
        data-testid={testId}
        onClick={onClick}
        className={cn(
          'flex size-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground [&>svg]:size-3.5 [&>svg]:shrink-0',
          className,
        )}
      >
        {children}
      </span>
    </Hint>
  );
}

export function RowHoverActions({ pinned, temporary, onPin, onUnpin, onArchive }: RowHoverActionsProps) {
  return (
    <span className="flex shrink-0 items-center">
      {!temporary && (
        <ActionGlyph
          label={pinned ? 'Unpin' : 'Pin'}
          testId="sessions-row-action-pin"
          className="absolute top-1/2 -left-4.5 size-4.5 -translate-y-1/2 bg-sidebar after:absolute after:-inset-1"
          onClick={stop(pinned ? onUnpin : onPin)}
        >
          {pinned ? <PinOffIcon /> : <PinIcon />}
        </ActionGlyph>
      )}
      <ActionGlyph
        label={temporary ? 'Discard' : 'Archive'}
        testId="sessions-row-action-archive"
        onClick={stop(onArchive)}
      >
        {temporary ? <Trash2Icon /> : <ArchiveIcon />}
      </ActionGlyph>
    </span>
  );
}
