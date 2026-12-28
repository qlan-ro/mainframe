/** When and where the automation runs: one sentence for one trigger, a list joined by "or" for several. */
import { Fragment, useState, type ReactNode } from 'react';
import type { AutomationTrigger } from '../contract';
import type { ValidationIssue } from '../domain/validate';
import { AddTrigger } from './AddTrigger';
import type { Projects } from './TriggerLabel';
import { TriggerRow } from './TriggerRow';

export interface WhenCardProps {
  /** When each schedule runs next, by trigger id. */
  notes?: Record<string, string>;
  projects?: Projects;
  projectId?: string | null;
  /** The project part of the sentence. */
  picker?: ReactNode;
  triggers: AutomationTrigger[];
  onChange: (next: AutomationTrigger[]) => void;
  /** The owning automation, absent until it is saved — the webhook card registers against it. */
  automationId?: string;
  issues: ValidationIssue[];
}

export function WhenCard({ triggers, onChange, notes, picker, projects = [], ...props }: WhenCardProps) {
  const [added, setAdded] = useState('');
  const runs = <span>Runs</span>;
  const single = triggers.length === 1;
  return (
    <div data-testid="automations-when" className="mb-6 flex flex-col gap-2 text-control">
      {!single && (
        <div className="flex min-h-8 flex-wrap items-center gap-2">
          {runs}
          {triggers.length === 0 && <span className="text-muted-foreground">when you run it by hand</span>}
          {picker}
        </div>
      )}
      {triggers.map((trigger, i) => (
        <Fragment key={trigger.id}>
          {i > 0 && <span className="pl-2.5 text-meta text-muted-foreground">or</span>}
          <TriggerRow
            {...props}
            trigger={trigger}
            projects={projects}
            sentence={single ? { before: runs, after: picker } : undefined}
            note={notes?.[trigger.id]}
            initialOpen={added === trigger.id}
            onChange={(next) => onChange(triggers.flatMap((t) => (t.id === trigger.id ? (next ?? []) : t)))}
            testId={'automations-trigger-' + trigger.id}
          />
        </Fragment>
      ))}
      <AddTrigger
        projectId={props.projectId}
        onAdd={(trigger) => {
          setAdded(trigger.id);
          onChange([...triggers, trigger]);
        }}
      />
    </div>
  );
}
