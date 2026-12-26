import { useRef, type ComponentPropsWithoutRef } from 'react';
import { useIsTruncated } from '@/lib/ui/use-is-truncated';
import { cn } from '@/lib/utils';

/** A name inside a control that already says it in full: it fades like `FadeLabel`, and opens no second label. */
export function FadeName({ className, children, ...props }: ComponentPropsWithoutRef<'span'>) {
  const ref = useRef<HTMLSpanElement>(null);
  const clipped = useIsTruncated(ref, children);
  return (
    <span
      ref={ref}
      className={cn('block min-w-0 overflow-hidden whitespace-nowrap', clipped && 'truncate-fade', className)}
      {...props}
    >
      {children}
    </span>
  );
}
