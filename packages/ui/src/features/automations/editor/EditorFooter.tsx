/** EditorFooter — whether the draft can be saved, and what is in the way. */
import { Check, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ValidationIssue } from '../domain/validate';

export function EditorFooter({ issues, isNew }: { issues: ValidationIssue[]; isNew: boolean }) {
  const errorCount = issues.filter((issue) => issue.level === 'error').length;
  return (
    <div className="flex min-h-[40px] shrink-0 items-center gap-2.5 border-t border-border bg-muted/40 px-4 py-2">
      {errorCount === 0 ? (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <span className="flex size-[16px] items-center justify-center rounded-full bg-success">
            <Check size={12} className="text-primary-foreground" aria-hidden />
          </span>
          {`Looks good · ready to ${isNew ? 'create' : 'save'}`}
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <TriangleAlert size={13} className="text-fail" aria-hidden />
          {errorCount} to fix
        </span>
      )}
      <div className="h-4 w-px bg-border" />
      <div data-testid="automations-editor-issues" className="flex flex-1 items-center gap-3.5 overflow-x-auto">
        {issues.length === 0 ? (
          <span className="text-xs text-muted-foreground">Every step’s inputs are available when it runs.</span>
        ) : (
          issues.map((issue, i) => (
            <span key={i} className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
              <span className={cn('size-1.5 rounded-full', issue.level === 'error' ? 'bg-fail' : 'bg-warning-dot')} />
              {issue.msg}
            </span>
          ))
        )}
      </div>
    </div>
  );
}
