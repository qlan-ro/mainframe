import type { CloudBotDelegation } from '@qlan-ro/mainframe-client-core/api/cloud-templates';

export const DELEGATION_LABELS: Record<CloudBotDelegation, string> = {
  ask: 'Ask first',
  manual: 'Manual',
};

export function formatProviderSummary(adapterId: string | null, model: string | null): string {
  if (!adapterId) return 'Member’s default provider';
  return model ? `${adapterId} · ${model}` : adapterId;
}
