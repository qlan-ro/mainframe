/** The rare settings of a step, folded under one line whose arrow stands below the step's icon. */
import { useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface MoreOptionsProps {
  children: ReactNode;
  testId: string;
  label?: string;
}

export function MoreOptions({ children, testId, label = 'More options' }: MoreOptionsProps) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        data-testid={testId}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="-ml-7 inline-flex items-center gap-3 rounded-sm text-body text-muted-foreground hover:text-foreground focus-visible:focus-line-inset"
      >
        <ChevronRight className={cn('size-4 transition-transform', open && 'rotate-90')} aria-hidden />
        {label}
      </button>
      {open && (
        <div data-testid={`${testId}-content`} className="mt-2.5 flex flex-col gap-2.5">
          {children}
        </div>
      )}
    </div>
  );
}
