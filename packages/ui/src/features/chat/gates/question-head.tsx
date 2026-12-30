/** The line a question opens with, live or answered: its icon in the column of the answers' marks, its words beside it. */
import type { ReactNode } from 'react';
import { QuestionIcon } from '@/components/ui/glyphs';
import { cn } from '@/lib/utils';

export function QuestionHeadRow({
  answered = false,
  counted,
  children,
}: {
  answered?: boolean;
  /** Leaves room for "1 of 2" in the card's corner. */
  counted: boolean;
  children: ReactNode;
}) {
  return (
    <div data-gate-head className={cn('flex items-start gap-2.5 px-4 pt-3.5 pb-2.5', counted && 'pr-16')}>
      <QuestionIcon
        aria-hidden
        data-testid="gate-head-tile"
        className={cn('mt-0.5 size-4 shrink-0', answered ? 'text-muted-foreground' : 'text-accent-ink')}
      />
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
