/** DetailsOverview — what an automation does, read-only: description, triggers and steps. */
import type { ActionCatalogEntry, AutomationDefinition } from '../contract';
import { TriggerChips } from '../library/TriggerChips';
import { StepOutline } from './StepOutline';

export interface DetailsOverviewProps {
  description?: string;
  definition: AutomationDefinition;
  catalog: ActionCatalogEntry[];
}

export function DetailsOverview({ description, definition, catalog }: DetailsOverviewProps) {
  return (
    <div data-testid="automations-details-overview" className="flex flex-col gap-[20px] px-[20px] py-[18px]">
      {description && <p className="text-sm text-muted-foreground">{description}</p>}

      <div>
        <h3 className="mb-[8px] text-xs font-semibold text-muted-foreground">When</h3>
        {definition.triggers.length === 0 ? (
          <p className="text-xs text-muted-foreground">No trigger — run it by hand.</p>
        ) : (
          <TriggerChips triggers={definition.triggers} />
        )}
      </div>

      <div>
        <h3 className="mb-[8px] text-xs font-semibold text-muted-foreground">Do</h3>
        <StepOutline steps={definition.steps} context={{ definition, catalog }} />
      </div>
    </div>
  );
}
