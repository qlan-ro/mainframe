import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** The parts the small windows with a large title share: conflicts, folders, shortcuts. */
export const WINDOW_TITLE = 'pr-10 text-lg/7';
/** The cross itself ends where the buttons end. */
export const WINDOW_CLOSE = 'top-5.5 text-muted-foreground';

/** A list from edge to edge. A line stands at its top or bottom only while more of it is hidden there. */
export function WindowScroll({ className, children, ...props }: ComponentProps<'div'>) {
  const frame = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState({ above: false, below: false });
  useEffect(() => {
    const outer = frame.current;
    const inner = content.current;
    if (!outer || !inner) return;
    const measure = () => {
      const above = outer.scrollTop > 0;
      const below = outer.scrollTop + outer.clientHeight < outer.scrollHeight - 1;
      setHidden((last) => (last.above === above && last.below === below ? last : { above, below }));
    };
    measure();
    outer.addEventListener('scroll', measure, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    observer?.observe(outer);
    observer?.observe(inner);
    return () => {
      outer.removeEventListener('scroll', measure);
      observer?.disconnect();
    };
  }, []);
  return (
    <div
      ref={frame}
      className={cn(
        '-mx-6 min-h-0 overflow-y-auto border-y px-4',
        hidden.above ? 'border-t-border' : 'border-t-transparent',
        hidden.below ? 'border-b-border' : 'border-b-transparent',
        className,
      )}
      {...props}
    >
      <div ref={content}>{children}</div>
    </div>
  );
}
