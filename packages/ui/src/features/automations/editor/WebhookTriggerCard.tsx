/**
 * WebhookTriggerCard — a webhook trigger in the editor. The daemon connects a
 * webhook from the saved definition, so an unsaved trigger has nothing to show.
 */
import type { WebhookTrigger } from '../contract';
import { selectAutomationById, useAutomationsStore } from '../data/use-automations-store';
import { WebhookConnection } from '../webhook/WebhookConnection';

export interface WebhookTriggerCardProps {
  trigger: WebhookTrigger;
  /** Absent until the automation is saved. */
  automationId?: string;
  testId: string;
}

export function WebhookTriggerCard({ trigger, automationId, testId }: WebhookTriggerCardProps) {
  const saved = useAutomationsStore(selectAutomationById(automationId ?? null));
  const persisted = saved?.definition.triggers.some((t) => t.id === trigger.id) ?? false;

  if (!automationId || !persisted) {
    return (
      <p data-testid={`${testId}-webhook`} className="mt-1 text-xs text-muted-foreground">
        You get its address and secret when you {automationId ? 'save' : 'create'} this automation.
      </p>
    );
  }
  return (
    <div className="mt-2">
      <WebhookConnection automationId={automationId} triggerId={trigger.id} testId={`${testId}-webhook`} />
    </div>
  );
}
