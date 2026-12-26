/** The menu behind Add trigger: everything that can start an automation, by name. */
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { AutomationTrigger } from '../contract';
import { AddButton } from '../parts/AddButton';
import { patternFor } from './schedule-patterns';

const GROUPS = [
  {
    label: 'On a schedule',
    choices: [
      { id: 'schedule', label: 'Every day' },
      { id: 'weekdays', label: 'Weekdays' },
      { id: 'weekly', label: 'On chosen days' },
      { id: '4', label: 'Every few hours' },
      { id: 'once', label: 'Once' },
    ],
  },
  {
    label: 'When something happens',
    choices: [
      { id: 'session.finished', label: 'A session finishes' },
      { id: 'automation.finished', label: 'Another automation finishes' },
      { id: 'automation.failed', label: 'Another automation fails' },
    ],
  },
  { label: 'From another app', choices: [{ id: 'webhook', label: 'Webhook', hint: 'a call to its web address' }] },
] as const;
type Choice = (typeof GROUPS)[number]['choices'][number]['id'];

function newTrigger(choice: Choice, projectId?: string | null): AutomationTrigger {
  const id = crypto.randomUUID();
  switch (choice) {
    case 'webhook':
      return { id, kind: 'webhook', hookId: crypto.randomUUID() };
    case 'session.finished':
      return { id, kind: 'event', event: choice, projectId: projectId ?? undefined };
    case 'automation.finished':
    case 'automation.failed':
      return { id, kind: 'event', event: choice };
    default:
      return { id, kind: 'schedule', schedule: patternFor(choice === 'schedule' ? 'daily' : choice), onMissed: 'skip' };
  }
}

export interface AddTriggerProps {
  /** A session trigger starts out watching this project. */
  projectId?: string | null;
  onAdd: (trigger: AutomationTrigger) => void;
}

export function AddTrigger({ projectId, onAdd }: AddTriggerProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <AddButton data-testid="automations-when-add">Add trigger</AddButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72 max-w-[90vw]" data-testid="automations-when-add-menu">
        {GROUPS.map(({ label, choices }) => (
          <DropdownMenuGroup key={label} aria-label={label}>
            <DropdownMenuLabel>{label}</DropdownMenuLabel>
            {choices.map((choice) => (
              <DropdownMenuItem
                key={choice.id}
                data-testid={'automations-when-add-' + choice.id}
                onSelect={() => onAdd(newTrigger(choice.id, projectId))}
              >
                {choice.label}
                {'hint' in choice && (
                  <span className="ml-auto text-meta font-normal text-muted-foreground">{choice.hint}</span>
                )}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
