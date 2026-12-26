import * as React from 'react';
import { cn } from '@/lib/utils';

export interface SectionHeaderProps {
  children: React.ReactNode;
  trailing?: React.ReactNode;
  className?: string;
  'data-testid'?: string;
}

export function SectionHeader({ children, trailing, className, ...rest }: SectionHeaderProps) {
  return (
    <div
      className={cn(
        'flex items-center justify-between px-2 pb-1 pt-1.5',
        'text-label font-medium text-muted-foreground',
        className,
      )}
      {...rest}
    >
      <span role="heading" aria-level={2}>
        {children}
      </span>
      {trailing}
    </div>
  );
}
