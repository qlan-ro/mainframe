/** The rows of the Computer Use tools. The app's window and typed text are in none of them. Pure. */
import { COMPUTER_RUN_TOOL, isComputerRowTool, type ComputerState } from '@qlan-ro/mainframe-types';
import { resolveResultText } from '../../tools/shared/result';
import type { ToolPart, ToolStatus } from './types';
import { displayText, record } from './values';

const PREFIX = 'mcp__mainframe__computer_';
export const COMPUTER_TOOLS = ['observe', 'act', 'request_app', 'status', 'release'].map((name) => PREFIX + name);

interface Words {
  readonly verb: string;
  readonly target: string;
  readonly receipt?: string;
}

/** The daemon's one line of a look or an action, and how the action that didn't finish ended. */
const ENDED = /^(.*?)(?:, then |: )(refused|cancelled|result unknown)$/;

function keptRow(part: ToolPart): { text: string; ended?: string } | undefined {
  if (!isComputerRowTool(part.toolName) || part.isError || part.result === undefined) return undefined;
  const line = resolveResultText(part.result).text.trim();
  const [, text = line, ended] = ENDED.exec(line) ?? [];
  return line ? { text, ended } : undefined;
}

const STATUSES: Record<string, ToolStatus> = {
  refused: 'failed',
  cancelled: 'stopped',
  'result unknown': 'unknown',
};

/** A call that returned can still hold an action that didn't happen, or may have. */
export function computerStatus(part: ToolPart): ToolStatus | undefined {
  const ended = keptRow(part)?.ended;
  return ended === undefined ? undefined : STATUSES[ended];
}

/** What the helper answers for a no. The daemon's error says so in a sentence for the agent. */
const saidNo = (part: ToolPart, status: ToolStatus): boolean =>
  status === 'failed' && resolveResultText(part.result).text.includes('The person said no');

/** Whether the row opens on something: only on why a call didn't work, if the row doesn't say it. */
export function computerRowOpens(part: ToolPart, status: ToolStatus): boolean {
  if (status === 'denied') return true;
  return status === 'failed' && computerStatus(part) === undefined && !saidNo(part, status);
}

const STATES: Partial<Record<ComputerState['state'], string>> = {
  off: 'switched off',
  helperMissing: 'helper not running',
  helperIncompatible: 'helper has another version',
  unconfirmed: 'not confirmed on the Mac yet',
  permissionMissing: 'macOS permission missing',
  waitingForApproval: 'not answered yet',
  ready: 'ready',
};

function resultState(part: ToolPart): Record<string, unknown> | undefined {
  if (part.isError || part.result === undefined) return undefined;
  try {
    return record(JSON.parse(resolveResultText(part.result).text));
  } catch {
    return undefined;
  }
}

const stateReceipt = (state: Record<string, unknown> | undefined): string | undefined =>
  STATES[state?.state as ComputerState['state']];

/** "Notes" of `/Applications/Notes.app`; a bundle ID as it is, until the answer names the app. */
function askedApp(part: ToolPart): string {
  const app = displayText(record(part.args)?.app);
  const inPath = /([^/]+)\.app\/*$/.exec(app);
  return inPath?.[1] ?? (app || 'an app');
}

function requestWords(part: ToolPart, status: ToolStatus): Words {
  const state = resultState(part);
  const control = (state?.mode ?? record(part.args)?.mode) === 'seeAndControl';
  const see = control ? 'to see and control' : 'to see';
  if (state?.state === 'active') {
    return { verb: `Allowed ${see}`, target: displayText(record(state.app)?.name) || askedApp(part) };
  }
  const open = status === 'running' || status === 'awaiting-approval';
  return {
    verb: `${open ? 'Asking' : 'Asked'} ${see}`,
    target: askedApp(part),
    receipt: saidNo(part, status) ? 'you said no' : stateReceipt(state),
  };
}

const PLAIN: Record<string, readonly [running: string, past: string, failed: string, target: string]> = {
  observe: ['Looking at', 'Looked at', 'Failed to look at', 'the app'],
  act: ['Using', 'Used', 'Failed to use', 'the app'],
  status: ['Checking', 'Checked', 'Failed to check', 'Computer Use'],
  release: ['Giving back', 'Gave back', 'Failed to give back', 'the app'],
};

/** A goal that hasn't started: the app isn't allowed (yet), or the call was refused. */
const askedOnly = (part: ToolPart): boolean =>
  part.toolName === COMPUTER_RUN_TOOL && part.result !== undefined && resultState(part)?.taskId === undefined;

/** The words of a computer tool's row, in place of its tool name; undefined for any other tool. */
export function computerWords(part: ToolPart, status: ToolStatus): Words | undefined {
  if (askedOnly(part)) return requestWords(part, status);
  if (!COMPUTER_TOOLS.includes(part.toolName)) return undefined;
  const kept = keptRow(part);
  if (kept) {
    const [verb = '', ...rest] = kept.text.split(' ');
    return { verb, target: rest.join(' '), receipt: kept.ended };
  }
  const tool = part.toolName.slice(PREFIX.length);
  if (tool === 'request_app') return requestWords(part, status);
  const [running, past, failed, target] = PLAIN[tool]!;
  const open = status === 'running' || status === 'awaiting-approval';
  const verb = open ? running : status === 'failed' ? failed : past;
  return { verb, target, receipt: tool === 'status' ? stateReceipt(resultState(part)) : undefined };
}
