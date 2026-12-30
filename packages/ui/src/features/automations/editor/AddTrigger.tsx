/** The menu behind Add trigger: everything that can start an automation, by name. */
import { Plus } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { AutomationTrigger } from '../contract';
import { newTrigger, TRIGGER_GROUPS } from './new-trigger';

export interface AddTriggerProps {
  /** A session trigger starts out watching this project. */
  projectId?: string | null;
  /** Nothing starts the automation yet but the person. */
  first: boolean;
  onAdd: (trigger: AutomationTrigger) => void;
}

export function AddTrigger({ projectId, first, onAdd }: AddTriggerProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-testid="automations-when-add"
          className="flex min-h-9 w-full items-start gap-2 rounded-md border border-border bg-card px-3 py-1.75 text-left text-body text-muted-foreground hover:bg-accent focus-visible:focus-line-inset data-[state=open]:bg-accent"
        >
          <Plus className="mx-0.5 my-[calc((1lh-1rem)/2)] size-4 shrink-0" aria-hidden />
          <span className="flex min-w-0 flex-wrap gap-x-6">
            <span>Add trigger</span>
            {first && <span>You run it by hand until you add one.</span>}
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72 max-w-[90vw]" data-testid="automations-when-add-menu">
        {TRIGGER_GROUPS.map(({ label, choices }) => (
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
