import type { ProviderQuota, QuotaWindow } from '@qlan-ro/mainframe-types';

export const QUOTA_PROVIDERS = [
  { id: 'claude', label: 'Claude' },
  { id: 'codex', label: 'Codex' },
  { id: 'agy', label: 'Google' },
] as const;

export function visibleQuotaProviders(byId: Record<string, ProviderQuota | undefined>) {
  return QUOTA_PROVIDERS.filter(({ id }) => id !== 'agy' || byId[id]);
}

export function windowLabel(window: QuotaWindow): string {
  const period = window.kind === 'session' ? '5-hour' : 'Weekly';
  const pool = window.label || (window.kind === 'weekly-model' ? 'model' : null);
  return pool ? `${period} · ${pool}` : period;
}
