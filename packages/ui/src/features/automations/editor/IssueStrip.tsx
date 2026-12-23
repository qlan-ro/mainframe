/** IssueStrip — a card's own issues: red when one blocks saving, amber when they only ask for a look. */
import { TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ValidationIssue } from '../domain/validate';

export const hasError = (issues: ValidationIssue[]): boolean => issues.some((issue) => issue.level === 'error');

export function IssueStrip({ issues, testId }: { issues: ValidationIssue[]; testId: string }) {
  if (issues.length === 0) return null;
  const bad = hasError(issues);
  return (
    <div
      id={testId}
      data-testid={testId}
      data-level={bad ? 'error' : 'warning'}
      className={cn(
        'flex flex-col gap-[4px] border-t-[0.5px] px-[12px] pt-[7px] pb-[8px]',
        bad ? 'border-fail/20 bg-fail/6' : 'border-warning-border bg-warning-surface',
      )}
    >
      {issues.map((issue, i) => (
        <span
          key={i}
          className={cn(
            'flex items-start gap-1.5 text-xs font-semibold',
            issue.level === 'error' ? 'text-fail' : 'text-warning',
          )}
        >
          <TriangleAlert size={12} className="mt-0.5 shrink-0" aria-hidden />
          {issue.msg}
        </span>
      ))}
    </div>
  );
}
