import { computerStatus } from './computer-row';
import { testOutcome } from './test-run';
import { credentialStatus } from './credential-row';
import { isChildWork } from './tool-kind';
import { statesFailure } from './tool-values';
import type { ToolPart, ToolStatus, TurnUnit } from './types';
import { record } from './values';

function statedStatus(part: ToolPart, pendingToolIds: ReadonlySet<string>): ToolStatus {
  const approval = part.approval;
  if (pendingToolIds.has(part.toolCallId) || (approval && approval.approved === undefined && !approval.resolution)) {
    return 'awaiting-approval';
  }
  const mainframe = record(part.providerMetadata?.mainframe);
  // Refused before it ran, by the viewer or a permission rule: neither a failure nor a stop (#563).
  if (approval?.approved === false || mainframe?.denied === true) return 'denied';
  const lifecycle = mainframe?.acpStatus;
  if (approval?.resolution || lifecycle === 'cancelled') return 'stopped';
  if (statesFailure(part)) return 'failed';
  const ended = computerStatus(part) ?? credentialStatus(part);
  if (ended) return ended;
  if (lifecycle === 'completed') return 'success';
  // ACP reads paused and any status it does not know as still in progress.
  if (typeof lifecycle === 'string') return 'running';
  if (part.status.type === 'incomplete') {
    if (part.status.reason === 'cancelled') return 'stopped';
    return part.status.reason === 'error' ? 'failed' : 'unknown';
  }
  if (part.status.type === 'running') return 'running';
  return part.status.type === 'complete' && part.result !== undefined ? 'success' : 'unknown';
}

export function resolveToolStatus(part: ToolPart, pendingToolIds: ReadonlySet<string>): ToolStatus {
  const stated = statedStatus(part, pendingToolIds);
  return stated === 'success' && testOutcome(part)?.state === 'failed' ? 'failed' : stated;
}

/**
 * Whether something says the turn a call belongs to was cancelled, or the agent
 * whose step it is (`around`). What an agent, a task or a workflow does may outlive
 * the turn that started it; its own evidence says how that stands.
 */
export function wasCancelled(
  { part, presentation }: Pick<TurnUnit, 'part' | 'presentation'>,
  around: boolean,
): boolean {
  if (part.type === 'tool-call' && isChildWork(part.toolName)) return false;
  const { status } = part;
  const cut = status.type === 'incomplete' && status.reason === 'cancelled';
  return around || cut || presentation?.state === 'cancelled';
}

/**
 * The status as far as anything can still act on it. `live`: the turn the call
 * belongs to is running. A call with no outcome in one that isn't claims none; it
 * reads stopped where its turn is known to be `cancelled`. Only a pending request
 * of the thread's own proves an approval is still awaited.
 */
export function settledStatus(
  part: ToolPart,
  pendingToolIds: ReadonlySet<string>,
  live: boolean,
  cancelled = false,
): ToolStatus {
  const status = resolveToolStatus(part, pendingToolIds);
  if (live) return status;
  const unfinished = status === 'running' || (status === 'awaiting-approval' && !pendingToolIds.has(part.toolCallId));
  if (!unfinished) return status;
  return cancelled ? 'stopped' : 'unknown';
}

/** A call that still runs or waits on the viewer. */
export const isOpenStep = ({ part }: TurnUnit, pending: ReadonlySet<string>): boolean =>
  part.type === 'tool-call' && ['running', 'awaiting-approval'].includes(resolveToolStatus(part, pending));
