import { Fragment, type ReactNode } from 'react';
import { FadeLabel } from '@/components/ui/fade-label';

interface TabFactsProps {
  /** Left, in one line with dots between them. Empty ones are left out. */
  facts: readonly ReactNode[];
  /** At the right end: a state, a time or something that opens. */
  end?: ReactNode;
  testId?: string;
  /** Names the line for a screen reader. */
  label?: string;
}

/** The grey line under what a workspace tab shows. */
export function TabFacts({ facts, end, testId = 'tab-facts', label = 'About this tab' }: TabFactsProps) {
  const shown = facts.filter((fact) => fact !== null && fact !== undefined && fact !== false && fact !== '');
  return (
    <div
      role="group"
      aria-label={label}
      data-testid={testId}
      className="flex h-7 shrink-0 items-center gap-3 border-t border-border bg-sidebar px-4 text-xs text-muted-foreground tabular-nums"
    >
      <span className="flex min-w-0 flex-1 items-center">
        {shown.map((fact, index) => (
          <Fragment key={index}>
            {index > 0 && (
              <span aria-hidden className="mx-1.5 shrink-0">
                ·
              </span>
            )}
            {typeof fact === 'string' ? (
              <FadeLabel className={index === 0 ? undefined : 'shrink-[0.2]'}>{fact}</FadeLabel>
            ) : (
              fact
            )}
          </Fragment>
        ))}
      </span>
      {end}
    </div>
  );
}
