/** Reads how a turn's steps went. Pure. */
import { callFacts, isBackgroundLaunch } from '../agent-call-facts';
import { parseDelegateResult } from '../../orchestration/delegate-result';
import { resolveResultText } from '../../tools/shared/result';
import { parseWorkflowLaunch } from '../../workflow/workflow-progress';
import { computerStatus } from './computer-row';
import { isChildWork, isMarkerTool, toolKind, type ToolKind } from './tool-kind';
import { settledStatus, wasCancelled } from './tool-status';
import { launchedOnly, savedDraft } from './tool-values';
import type { ToolPart, Turn, TurnChild, TurnDraft, TurnUnit } from './types';

const isTool = (part: TurnUnit['part']): part is ToolPart => part.type === 'tool-call';

/** The turn's steps as tool calls, markers left out. */
export function workTools(units: readonly TurnUnit[]): ToolPart[] {
  return units.flatMap(({ part }) => (isTool(part) && !isMarkerTool(part.toolName) ? [part] : []));
}

/**
 * The turn's failed steps as the daemon stamps them (`outcome`): failed, or retried
 * when a later step making the same call succeeded. `settledSteps` reads the steps'
 * own status, which a live child's can change.
 */
export function failedSteps(work: readonly TurnUnit[], pending: ReadonlySet<string>, live: boolean) {
  const failed: string[] = [];
  const failedKinds: ToolKind[] = [];
  const retried: string[] = [];
  const settledSteps: Turn['settledSteps'][number][] = [];
  for (const { part, stamp } of work) {
    if (!isTool(part) || isMarkerTool(part.toolName)) continue;
    if (stamp?.outcome === 'failed') {
      failed.push(part.toolCallId);
      failedKinds.push(toolKind(part.toolName));
    } else if (stamp?.outcome === 'retried') retried.push(part.toolCallId);
  }
  const tools = workTools(work);
  for (let index = tools.length - 1; index >= 0; index--) {
    const tool = tools[index]!;
    const status = settledStatus(tool, pending, live);
    const succeeded = status === 'success' && !launchedOnly(tool);
    if (succeeded || status === 'failed' || isChildWork(tool.toolName)) {
      settledSteps.push({
        id: tool.toolCallId,
        failed: status === 'failed',
        succeeded:
          succeeded &&
          !['delegate', 'workflow'].includes(toolKind(tool.toolName)) &&
          !(toolKind(tool.toolName) === 'subagent' && isBackgroundLaunch({ part: tool, messageId: '' })),
      });
    }
  }
  return { failed, failedKinds, retried, settledSteps };
}

/**
 * Whether nothing says how a step ended. A sub-agent's call is left out: what the
 * daemon lists of it says so too (`live-children`). So is an action in a Mac app whose
 * own row says that its result is unknown.
 */
export function hasUnknownStep(work: readonly TurnUnit[], pending: ReadonlySet<string>, live: boolean): boolean {
  return work.some(
    (unit) =>
      isTool(unit.part) &&
      toolKind(unit.part.toolName) !== 'subagent' &&
      computerStatus(unit.part) === undefined &&
      settledStatus(unit.part, pending, live, wasCancelled(unit, false)) === 'unknown',
  );
}

/** A sub-agent waits on the viewer when any call in its own transcript does. */
export function nestedPending(part: ToolPart, pending: ReadonlySet<string>): boolean {
  return (part.messages ?? []).some((message) =>
    message.content.some(
      (entry) =>
        entry.type === 'tool-call' && (pending.has(entry.toolCallId) || nestedPending(entry as ToolPart, pending)),
    ),
  );
}

function childOf(tool: ToolPart, pending: ReadonlySet<string>, live: boolean): TurnChild {
  const status = nestedPending(tool, pending) ? 'awaiting-approval' : settledStatus(tool, pending, live);
  const kind = toolKind(tool.toolName);
  const base = { toolCallId: tool.toolCallId, kind: kind === 'workflow' ? 'workflow' : 'agent', status } as const;
  if (kind === 'workflow') {
    return { ...base, workflowTaskId: parseWorkflowLaunch(resolveResultText(tool.result).text).taskId };
  }
  if (kind === 'delegate') {
    const launch = parseDelegateResult(resolveResultText(tool.result).text);
    return { ...base, taskChatId: launch?.childChatId, taskId: launch?.taskId, taskStatus: launch?.status };
  }
  return { ...base, call: callFacts({ part: tool, messageId: '' }, pending) };
}

export function turnChildren(tools: readonly ToolPart[], pending: ReadonlySet<string>, live: boolean): TurnChild[] {
  return tools.filter((tool) => isChildWork(tool.toolName)).map((tool) => childOf(tool, pending, live));
}

export function turnDrafts(tools: readonly ToolPart[]): TurnDraft[] {
  return tools.flatMap((tool) => {
    const draft = toolKind(tool.toolName) === 'artifact-draft' && savedDraft(tool);
    return draft ? [{ id: draft.artifactId, title: draft.title }] : [];
  });
}
