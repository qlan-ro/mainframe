import type { Ref } from 'react';
import { ArrowLeftIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { cn } from '@/lib/utils';

interface Props {
  /** The page it returns to. */
  to: string;
  testId: string;
  onClick: () => void;
  className?: string;
  ref?: Ref<HTMLButtonElement>;
}

/** Stands right before a page's title. */
export function BackArrow({ to, testId, onClick, className, ref }: Props) {
  const label = `Back to ${to}`;
  return (
    <Hint label={label}>
      <Button
        ref={ref}
        variant="ghost"
        size="icon"
        className={cn('-ml-2 text-muted-foreground', className)}
        aria-label={label}
        data-testid={testId}
        onClick={onClick}
      >
        <ArrowLeftIcon />
      </Button>
    </Hint>
  );
}
