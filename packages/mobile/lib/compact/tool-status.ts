import type { CompactToolPart, ToolStatus } from './types';

/**
 * The state a call is in, from explicit lifecycle or permission information only. A result's wording
 * never decides it. A call with no lifecycle at all (an older daemon) is judged by its result: present
 * means done, absent means running while its turn runs and unknown otherwise.
 */
export function resolveToolStatus(part: CompactToolPart, pendingToolIds: ReadonlySet<string>): ToolStatus {
  if (pendingToolIds.has(part.toolCallId)) return 'awaiting-approval';
  const lifecycle = part.status;
  if (lifecycle === 'cancelled') return 'stopped';
  if (part.result?.isError === true || lifecycle === 'failed') return 'failed';
  if (lifecycle === 'pending' || lifecycle === 'in_progress') return 'running';
  if (lifecycle === 'completed') return 'success';
  if (part.result !== undefined) return 'success';
  return part.live ? 'running' : 'unknown';
}
