/** DetailsOverview — what an automation does, read-only: description, triggers and steps. */
import { SectionHeader } from '@/components/ui/section-header';
import type { ActionCatalogEntry, AutomationDefinition } from '../contract';
import { TriggerChips } from '../library/TriggerChips';
import { WebhookConnection } from '../webhook/WebhookConnection';
import { StepOutline } from './StepOutline';

export interface DetailsOverviewProps {
  automationId: string;
  description?: string;
  definition: AutomationDefinition;
  catalog: ActionCatalogEntry[];
}

export function DetailsOverview({ automationId, description, definition, catalog }: DetailsOverviewProps) {
  return (
    <div data-testid="automations-details-overview" className="flex flex-col gap-[20px] px-[20px] py-[18px]">
      {description && <p className="text-sm text-muted-foreground">{description}</p>}

      <div>
        <SectionHeader className="px-0">When</SectionHeader>
        {definition.triggers.length === 0 ? (
          <p className="text-xs text-muted-foreground">No trigger. Run it by hand.</p>
        ) : (
          <div className="flex max-w-[620px] flex-col gap-2.5">
            <TriggerChips triggers={definition.triggers} />
            {definition.triggers
              .filter((trigger) => trigger.kind === 'webhook')
              .map(({ id }) => (
                <WebhookConnection
                  key={`${automationId}-${id}`}
                  automationId={automationId}
                  triggerId={id}
                  testId={`automations-webhook-${id}`}
                />
              ))}
          </div>
        )}
      </div>

      <div>
        <SectionHeader className="px-0">Do</SectionHeader>
        <StepOutline steps={definition.steps} context={{ definition, catalog }} />
      </div>
    </div>
  );
}
