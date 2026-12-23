/** EditorFooter — whether the draft can be saved, and a link to each thing in the way. */
import { Check, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { AutomationDefinition, AutomationStep } from '../contract';
import { childBodies, type ValidationIssue } from '../domain/validate';
import { issueKey, stepKey, triggerKey } from './issue-focus';
import { TRIGGER_META } from './trigger-meta';
import { VERB_META } from './verb-meta';

export interface EditorFooterProps {
  issues: ValidationIssue[];
  definition: AutomationDefinition;
  isNew: boolean;
  /** Opens and focuses the card with this key. */
  onOpen: (key: string) => void;
}

function cardNames({ triggers, steps }: AutomationDefinition): Map<string, string> {
  const names = new Map(triggers.map((trigger) => [triggerKey(trigger.id), TRIGGER_META[trigger.kind].label]));
  const walk = (body: AutomationStep[]) => {
    for (const step of body) {
      names.set(stepKey(step.id), VERB_META[step.kind].label);
      childBodies(step).forEach(walk);
    }
  };
  walk(steps);
  return names;
}

function Verdict({ issues, isNew }: Pick<EditorFooterProps, 'issues' | 'isNew'>) {
  const errors = issues.filter((issue) => issue.level === 'error').length;
  const ready = `ready to ${isNew ? 'create' : 'save'}`;
  const clean = issues.length === 0;
  return (
    <span className="inline-flex h-5 shrink-0 items-center gap-1.5 text-xs font-semibold text-foreground">
      {clean ? (
        <span className="flex size-[16px] items-center justify-center rounded-full bg-success">
          <Check size={12} className="text-primary-foreground" aria-hidden />
        </span>
      ) : (
        <TriangleAlert size={13} className={errors > 0 ? 'text-fail' : 'text-warning'} aria-hidden />
      )}
      {clean ? `Looks good · ${ready}` : errors > 0 ? `${errors} to fix` : `${issues.length} to check · ${ready}`}
    </span>
  );
}

export function EditorFooter({ issues, definition, isNew, onOpen }: EditorFooterProps) {
  const names = cardNames(definition);
  return (
    <div className="flex min-h-[40px] shrink-0 items-start gap-3 border-t border-border bg-muted/40 px-4 py-2.5">
      <Verdict issues={issues} isNew={isNew} />
      <ul data-testid="automations-editor-issues" className="flex max-h-32 min-w-0 flex-1 flex-col overflow-auto">
        {issues.length === 0 && (
          <li className="text-xs leading-5 text-muted-foreground">Every step and trigger is filled in.</li>
        )}
        {issues.map((issue, i) => {
          const key = issueKey(issue);
          const name = key && names.get(key);
          return (
            <li key={i} className="flex items-start gap-1.5 text-xs leading-5 text-muted-foreground">
              <span
                className={cn(
                  'mt-[7px] size-1.5 shrink-0 rounded-full',
                  issue.level === 'error' ? 'bg-fail' : 'bg-warning-dot',
                )}
              />
              {name ? (
                <button
                  type="button"
                  data-testid={`automations-editor-issue-${i}`}
                  onClick={() => onOpen(key)}
                  className="min-w-0 rounded-sm text-left hover:text-foreground hover:underline focus-visible:focus-line-inset"
                >
                  <span className="font-semibold text-foreground">{name}:</span> {issue.msg}
                </button>
              ) : (
                issue.msg
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
