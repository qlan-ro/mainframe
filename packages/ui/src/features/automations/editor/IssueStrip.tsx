/** What is missing or odd about one card: plain words behind a single triangle, red when it blocks saving. */
import { TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ValidationIssue } from '../domain/validate';

export const hasError = (issues: ValidationIssue[]): boolean => issues.some((issue) => issue.level === 'error');

export function IssueStrip({ issues, testId }: { issues: Pick<ValidationIssue, 'level' | 'msg'>[]; testId: string }) {
  if (issues.length === 0) return null;
  const bad = issues.some((issue) => issue.level === 'error');
  return (
    <span
      id={testId}
      data-testid={testId}
      data-level={bad ? 'error' : 'warning'}
      className="flex min-w-0 items-start gap-1.5 text-body text-foreground"
    >
      <TriangleAlert aria-hidden className={cn('mt-[3px] size-3.5 shrink-0', bad ? 'text-fail' : 'text-warning')} />
      <span className="min-w-0 wrap-anywhere">{issues.map((issue) => issue.msg).join(' ')}</span>
    </span>
  );
}
