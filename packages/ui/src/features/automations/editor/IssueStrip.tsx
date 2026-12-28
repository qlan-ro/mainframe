/** IssueStrip — a card's own issues: red when one blocks saving, amber when they only ask for a look. */

import { AlertTriangle } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ValidationIssue } from '../domain/validate';

export const hasError = (issues: ValidationIssue[]): boolean => issues.some((issue) => issue.level === 'error');

export function IssueStrip({
  issues,
  testId,
  className,
}: {
  issues: ValidationIssue[];
  testId: string;
  className?: string;
}) {
  if (issues.length === 0) return null;
  const bad = hasError(issues);
  return (
    <div
      id={testId}
      data-testid={testId}
      data-level={bad ? 'error' : 'warning'}
      className={cn('flex flex-col gap-1', className)}
    >
      {issues.map((issue, i) => (
        <span
          key={i}
          className={cn(
            'flex items-start gap-1.5 text-xs font-semibold',
            issue.level === 'error' ? 'text-fail' : 'text-warning',
          )}
        >
          <AlertTriangle aria-hidden className="mt-px size-3.5 shrink-0" />
          {issue.msg}
        </span>
      ))}
    </div>
  );
}
