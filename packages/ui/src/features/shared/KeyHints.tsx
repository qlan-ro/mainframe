import { Fragment } from 'react';
import { cn } from '@/lib/utils';

/** What the keys do in the window they stand in: `[key, what it does]`. */
export function KeyHints({ hints, className }: { hints: readonly (readonly [string, string])[]; className?: string }) {
  return (
    <span className={cn('min-w-0 text-meta text-muted-foreground', className)}>
      {hints.map(([key, does], index) => (
        <Fragment key={key}>
          {index > 0 && ' · '}
          <span className="whitespace-nowrap">
            <kbd className="rounded-[4px] bg-code-surface px-1 font-mono text-xs/[15px]">{key}</kbd> {does}
          </span>
        </Fragment>
      ))}
    </span>
  );
}
