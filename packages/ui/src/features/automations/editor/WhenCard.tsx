import { useState, Fragment, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { patternFor } from './schedule-patterns';
import type { Projects } from './TriggerLabel';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { AutomationTrigger } from '../contract';
import type { ValidationIssue } from '../domain/validate';
import { TriggerRow } from './TriggerRow';

const options = [
  ['schedule', 'Every day'],
  ['weekdays', 'Weekdays'],
  ['weekly', 'On chosen days'],
  ['4', 'Every 4 hours'],
  ['once', 'Once'],
  ['session.finished', 'A session finishes'],
  ['automation.finished', 'Another automation finishes'],
  ['automation.failed', 'Another automation fails'],
  ['webhook', 'Webhook'],
] as const;
type Choice = (typeof options)[number][0];
function newTrigger(value: Choice, projectId?: string | null): AutomationTrigger {
  const id = crypto.randomUUID();
  if (value === 'webhook') return { id, kind: 'webhook', hookId: crypto.randomUUID() };
  if (value === 'session.finished') return { id, kind: 'event', event: value, projectId: projectId ?? undefined };
  if (value === 'automation.finished' || value === 'automation.failed') return { id, kind: 'event', event: value };
  return { id, kind: 'schedule', schedule: patternFor(value === 'schedule' ? 'daily' : value), onMissed: 'skip' };
}
export interface WhenCardProps {
  times?: Record<string, string>;
  projects?: Projects;
  projectId?: string | null;
  picker?: ReactNode;
  triggers: AutomationTrigger[];
  onChange: (next: AutomationTrigger[]) => void;
  /** The owning automation, absent until it is saved — the webhook card registers against it. */
  automationId?: string;
  issues: ValidationIssue[];
}

export function WhenCard({
  triggers,
  onChange,
  automationId,
  issues,
  projects = [],
  projectId,
  times,
  picker,
}: WhenCardProps) {
  const [added, setAdded] = useState('');
  function add(choice: Choice) {
    const trigger = newTrigger(choice, projectId);
    setAdded(trigger.id);
    onChange([...triggers, trigger]);
  }
  return (
    <div className="mb-5 flex flex-col gap-1 text-body">
      <div className="flex flex-wrap items-start gap-2">
        <span className="mt-1.5">Runs</span>
        <div className="min-w-0 flex-[1_1_15rem]">
          {triggers.length === 0 && <span className="block pt-1.5 text-muted-foreground">when you run it by hand</span>}
          {triggers.map((trigger, i) => (
            <Fragment key={trigger.id}>
              {i > 0 && <span className="text-meta text-muted-foreground">or</span>}
              <TriggerRow
                trigger={trigger}
                projects={projects}
                projectId={projectId}
                next={times?.[trigger.id]}
                initialOpen={added === trigger.id}
                onChange={(next) => onChange(triggers.flatMap((t) => (t.id === trigger.id ? (next ?? []) : t)))}
                automationId={automationId}
                issues={issues}
                testId={'automations-trigger-' + trigger.id}
              />
            </Fragment>
          ))}
        </div>
        {picker}
      </div>
      <AddTrigger add={add} />
    </div>
  );
}

function AddTrigger({ add }: { add: (choice: Choice) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="xs" className="self-start border-dashed" data-testid="automations-when-add">
          + Add trigger
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" data-testid="automations-when-add-menu">
        {options.map(([id, label]) => (
          <DropdownMenuItem key={id} data-testid={'automations-when-add-' + id} onSelect={() => add(id)}>
            {label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
