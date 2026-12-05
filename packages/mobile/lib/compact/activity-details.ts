import type { CompactPart } from './types';
import { isExploration } from './activity-label';
import { resolveToolStatus } from './tool-status';

/**
 * Whether a group member has a step to show when its group opens. Reasoning never does. An exploration
 * call that has not finished only names itself on the group's header.
 */
export function hasActivityDetail(part: CompactPart, pendingToolIds: ReadonlySet<string>): boolean {
  if (part.type !== 'tool-call') return false;
  if (!isExploration(part)) return true;
  const status = resolveToolStatus(part, pendingToolIds);
  return status !== 'running' && status !== 'unknown';
}
