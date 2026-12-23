import { cn } from '@/lib/utils';
import { Hint } from '@/components/ui/hint';
import type { ExecutionMode } from '@qlan-ro/mainframe-types';
import { PERMISSION_MODES } from '../composer/config-toolbar/permission-modes';

export interface PlanExecModeControlProps {
  value: ExecutionMode;
  onChange: (m: ExecutionMode) => void;
  /** Only an adapter advertising `capabilities.autoMode` gets the Auto segment. */
  autoAllowed?: boolean;
}

/**
 * Deliberately NOT a `ToggleGroup`: every segment is Hint-wrapped, and
 * `TooltipTrigger asChild` overwrites the child's `data-state`, so the
 * primitive's whole `data-[state=on]:*` treatment would be dead and re-specified
 * here anyway. Radix's `type="single"` also swaps `aria-pressed` for
 * `role="radio"`/`aria-checked`, which an e2e case pins. Chrome is the ledger's
 * segmented recipe: a `bg-muted` pad, active item `bg-background shadow-sm`.
 */
export function PlanExecModeControl({ value, onChange, autoAllowed }: PlanExecModeControlProps) {
  const options = PERMISSION_MODES.filter((o) => o.id !== 'auto' || autoAllowed === true);

  return (
    <div
      data-gate-exec-modes
      role="group"
      aria-label="Run the plan in"
      className="inline-flex flex-wrap gap-0.5 rounded-md border border-border bg-chrome-chip p-0.5"
    >
      {options.map(({ id, label, Icon, description, tone }) => {
        const selected = value === id;

        return (
          <Hint key={id} label={description}>
            <button
              type="button"
              data-testid={`chat-plan-execmode-${id}`}
              aria-pressed={selected}
              onClick={() => onChange(id)}
              className={cn(
                'inline-flex min-h-6 items-center gap-1.5 rounded-sm px-2.5 py-1',
                'text-label/[1.45] font-semibold transition-colors',
                'focus-visible:focus-line',
                selected && ['bg-card shadow-segment', tone ? 'text-warning' : 'text-foreground'],
                !selected && 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Icon className="size-3 shrink-0" />
              {label}
            </button>
          </Hint>
        );
      })}
    </div>
  );
}
