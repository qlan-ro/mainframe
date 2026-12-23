/**
 * WhenCard — trigger rows + add menu (ts153 wf2-editor.jsx `WfTriggerAdd` +
 * the "When" band's trigger list). Offers schedule/event/webhook only — the
 * contract's `AutomationTrigger` union has no "manual" variant (manual
 * running is always available regardless of what's in `triggers[]`).
 *
 * The add-trigger trigger is wrapped in `Hint` (wraps, never sits inside —
 * see `TokenPicker`'s identical binding convention).
 */
import { Calendar, Globe, Zap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Hint } from '@/components/ui/hint';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { AutomationTrigger } from '../contract';
import type { ValidationIssue } from '../domain/validate';
import { TriggerRow } from './TriggerRow';

interface TriggerAddOption {
  kind: AutomationTrigger['kind'];
  icon: LucideIcon;
  label: string;
  hint: string;
}

const TRIGGER_ADD_OPTIONS: TriggerAddOption[] = [
  { kind: 'schedule', icon: Calendar, label: 'On a schedule', hint: 'Runs automatically at set times' },
  { kind: 'event', icon: Zap, label: 'When something happens', hint: 'React to an event' },
  { kind: 'webhook', icon: Globe, label: 'Webhook', hint: 'An auto-generated URL calls it' },
];

function newTrigger(kind: AutomationTrigger['kind']): AutomationTrigger {
  const id = crypto.randomUUID();
  if (kind === 'schedule') return { id, kind, schedule: { type: 'daily', at: '09:00' }, onMissed: 'skip' };
  if (kind === 'event') return { id, kind, event: 'session.finished' };
  // The hookId is the trigger's own path segment, not the trigger id — the
  // daemon registers it verbatim, so it must not read as a placeholder.
  return { id, kind: 'webhook', hookId: crypto.randomUUID() };
}

export interface WhenCardProps {
  triggers: AutomationTrigger[];
  onChange: (next: AutomationTrigger[]) => void;
  /** The owning automation, absent until it is saved — the webhook card registers against it. */
  automationId?: string;
  issues: ValidationIssue[];
}

export function WhenCard({ triggers, onChange, automationId, issues }: WhenCardProps) {
  function setAt(index: number, next: AutomationTrigger | null) {
    const arr = triggers.slice();
    if (next === null) arr.splice(index, 1);
    else arr[index] = next;
    onChange(arr);
  }

  function add(kind: AutomationTrigger['kind']) {
    onChange([...triggers, newTrigger(kind)]);
  }

  return (
    <div className="flex flex-col gap-[7px]">
      {triggers.map((trigger, i) => (
        <TriggerRow
          key={trigger.id}
          trigger={trigger}
          onChange={(next) => setAt(i, next)}
          automationId={automationId}
          issues={issues}
          testId={`automations-trigger-${trigger.id}`}
        />
      ))}
      {triggers.length === 0 && (
        <div className="text-xs text-muted-foreground">No trigger yet — you’ll run it by hand.</div>
      )}
      <DropdownMenu>
        <Hint label="Add a trigger">
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              data-testid="automations-when-add"
              className="self-start text-xs font-semibold text-accent-ink"
            >
              + Add a trigger
            </button>
          </DropdownMenuTrigger>
        </Hint>
        <DropdownMenuContent data-testid="automations-when-add-menu" align="start" className="w-64">
          {TRIGGER_ADD_OPTIONS.map((option) => {
            const Icon = option.icon;
            return (
              <DropdownMenuItem
                key={option.kind}
                data-testid={`automations-when-add-${option.kind}`}
                onSelect={() => add(option.kind)}
                className="items-start gap-2.5 p-2"
              >
                <span className="flex size-6 shrink-0 items-center justify-center rounded-sm bg-mf-auto-kind-call/12">
                  <Icon className="size-3 text-mf-auto-kind-call" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold">{option.label}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{option.hint}</span>
                </span>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
