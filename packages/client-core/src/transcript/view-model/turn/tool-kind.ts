/** Which row, marker or card a tool call is drawn as (T1a, T1g). */
import {
  ARTIFACT_CREATE_TOOL,
  AUTOMATION_PROPOSE_TOOL,
  CHAT_MOVE_PROPOSE_TOOL,
  COMPUTER_RUN_TOOL,
  HTML_RENDER_TOOL,
  IMPORTED_STEP_TOOL,
  RESULT_SHOW_TOOL,
} from '@qlan-ro/mainframe-types';
import { COMPUTER_TOOLS } from './computer-row';

export type ToolKind =
  | 'read'
  | 'edit'
  | 'write'
  | 'glob'
  | 'grep'
  | 'list'
  | 'web-search'
  | 'fetch'
  | 'shell'
  | 'subagent'
  | 'delegate'
  | 'workflow'
  | 'artifact'
  | 'html-preview'
  | 'artifact-draft'
  | 'shown-result'
  | 'move-request'
  | 'automation-proposal'
  | 'computer'
  | 'imported'
  | 'mcp'
  | 'unknown';

const kinds = new Map<string, ToolKind>([
  ['Read', 'read'],
  ['Edit', 'edit'],
  ['Write', 'write'],
  ['Glob', 'glob'],
  ['Grep', 'grep'],
  ['LS', 'list'],
  ['WebSearch', 'web-search'],
  ['WebFetch', 'fetch'],
  ['Bash', 'shell'],
  ['Task', 'subagent'],
  ['CollabAgent', 'subagent'],
  ['mcp__mainframe__delegate_task', 'delegate'],
  [COMPUTER_RUN_TOOL, 'delegate'],
  ['Workflow', 'workflow'],
  ['RunWorkflow', 'workflow'],
  ['Artifact', 'artifact'],
  [HTML_RENDER_TOOL, 'html-preview'],
  [ARTIFACT_CREATE_TOOL, 'artifact-draft'],
  [RESULT_SHOW_TOOL, 'shown-result'],
  [CHAT_MOVE_PROPOSE_TOOL, 'move-request'],
  [AUTOMATION_PROPOSE_TOOL, 'automation-proposal'],
  ...COMPUTER_TOOLS.map((name) => [name, 'computer'] as const),
  [IMPORTED_STEP_TOOL, 'imported'],
]);

/** Event tools: pills on the spine, outside the folded work. */
const markers: ReadonlySet<string> = new Set([
  'Skill',
  'ExitPlanMode',
  'ScheduleWakeup',
  'CronCreate',
  'CronDelete',
  'CronList',
  'Monitor',
  'EnterWorktree',
  'ExitWorktree',
  'PushNotification',
  // They ask the viewer something, so they can't fold away with the work.
  CHAT_MOVE_PROPOSE_TOOL,
  AUTOMATION_PROPOSE_TOOL,
]);

export function toolKind(name: string): ToolKind {
  return kinds.get(name) ?? (name.startsWith('mcp__') ? 'mcp' : 'unknown');
}
export function isMarkerTool(name: string): boolean {
  return markers.has(name) || isQuestionTool(name);
}
/** An answered question stays outside the work as a small card (T1g). */
export function isQuestionTool(name: string): boolean {
  return name === 'AskUserQuestion';
}
/** Work that can outlive the call that started it, and holds its turn open (T1e). */
export function isChildWork(name: string): boolean {
  return ['subagent', 'delegate', 'workflow'].includes(toolKind(name));
}
