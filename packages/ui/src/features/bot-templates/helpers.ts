import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudBotDelegation } from '@qlan-ro/mainframe-client-core/api/cloud-templates';

export const DELEGATION_LABELS: Record<CloudBotDelegation, string> = {
  ask: 'Ask first',
  manual: 'Manual',
};

export function formatTemplateError(error: unknown, fallback: string): string {
  if (error instanceof CloudError) return error.message || fallback;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export function isStaleRevision(error: unknown): boolean {
  return error instanceof CloudError && (error.status === 409 || error.code === 'stale_revision');
}

export function createRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
