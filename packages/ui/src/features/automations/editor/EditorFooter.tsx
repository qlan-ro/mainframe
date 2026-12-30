/** EditorFooter — whether the draft can be saved, and the name of each step or trigger in the way. */
import { Check, TriangleAlert } from 'lucide-react';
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

/** Every trigger and step by name, from top to bottom. */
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

type Entry = { key: string; name: string } | { key: null; msg: string };

/** What to go through: each card once, after the sentences that belong to no card. */
function entriesFor(issues: ValidationIssue[], definition: AutomationDefinition): Entry[] {
  const names = cardNames(definition);
  const keys = new Set(issues.map(issueKey));
  const general = issues.filter((issue) => !names.has(issueKey(issue) ?? ''));
  return [
    ...general.map(({ msg }) => ({ key: null, msg })),
    ...[...names].filter(([key]) => keys.has(key)).map(([key, name]) => ({ key, name })),
  ];
}

function Verdict({ bad, count, isNew }: { bad: boolean; count: number; isNew: boolean }) {
  const ready = `ready to ${isNew ? 'create' : 'save'}`;
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-body font-semibold text-foreground">
      {count === 0 ? (
        <span className="flex size-4 items-center justify-center rounded-full bg-success">
          <Check size={12} className="text-primary-foreground" aria-hidden />
        </span>
      ) : (
        <TriangleAlert size={13} className={bad ? 'text-fail' : 'text-warning'} aria-hidden />
      )}
      {count === 0 ? `Looks good · ${ready}` : bad ? `${count} to fix` : `${count} to check · ${ready}`}
    </span>
  );
}

export function EditorFooter({ issues, definition, isNew, onOpen }: EditorFooterProps) {
  const errors = issues.filter((issue) => issue.level === 'error');
  const bad = errors.length > 0;
  const entries = entriesFor(bad ? errors : issues, definition);
  return (
    <div className="shrink-0 border-t border-border bg-muted/40">
      <div className="mx-auto flex min-h-10 max-w-[620px] items-start gap-3 px-6 py-2.5">
        <Verdict bad={bad} count={entries.length} isNew={isNew} />
        <ul
          data-testid="automations-editor-issues"
          className="flex max-h-16 min-w-0 flex-1 flex-wrap gap-x-4 overflow-auto text-body text-muted-foreground"
        >
          {entries.length === 0 && <li>Every step and trigger is filled in.</li>}
          {entries.map((entry, i) => (
            <li key={i} className="min-w-0">
              {entry.key === null ? (
                entry.msg
              ) : (
                <button
                  type="button"
                  data-testid={`automations-editor-issue-${i}`}
                  onClick={() => onOpen(entry.key)}
                  className="rounded-sm text-left hover:text-foreground hover:underline focus-visible:focus-line-inset"
                >
                  {entry.name}
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
