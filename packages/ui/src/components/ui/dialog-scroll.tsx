import { useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** The part of a long form that scrolls. One line across the dialog ends it when it doesn't fit. */
export function DialogScroll({ className, children, ...props }: ComponentProps<'div'>) {
  const frame = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const outer = frame.current;
    const inner = content.current;
    if (!outer || !inner || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setCut(outer.scrollHeight > outer.clientHeight + 1));
    observer.observe(outer);
    observer.observe(inner);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={frame}
      className={cn(
        '-mx-6 -mt-1 min-h-0 flex-1 overflow-y-auto border-b px-6 pt-1',
        cut ? 'border-border' : 'border-transparent',
      )}
      {...props}
    >
      <div ref={content} className={cn('flex flex-col gap-5 pb-5', className)}>
        {children}
      </div>
    </div>
  );
}
