/**
 * The row grammar every tool shares (T1, T1a): verb, target, where, receipt.
 * Pure; `ToolRow` adds the glyph, the live clock and the body.
 */
import type { ToolTiming } from '../transcript-message';
import { resolveToolDiff } from '../../tools/shared/diff-data';
import { printedText, resolveResultText, resultImages } from '../../tools/shared/result';
import { commandWords } from './command-words';
import { computerWords } from './computer-row';
import { testOutcome } from './test-run';
import { credentialWords } from './credential-row';
import { toolKind, type ToolKind } from './tool-kind';
import {
  agentName,
  argText,
  commandSummary,
  createsFile,
  describedWords,
  exitCode,
  lineCount,
  nonBlankLines,
  runsInBackground,
  savedDraft,
  toolTarget,
  type ToolTarget,
} from './tool-values';
import type { DiffStats, ToolPart, ToolStatus } from './types';
import { displayText, record } from './values';

export interface ToolRowFacts extends ToolTarget {
  readonly kind: ToolKind;
  readonly status: ToolStatus;
  readonly verb: string;
  /** An agent's name leads its row. */
  readonly strong?: boolean;
  /** "8 lines", "exit 0", "stopped"; the row appends the duration. */
  readonly receipt?: string;
  readonly diff?: DiffStats;
  readonly timing?: ToolTiming;
  readonly reportedDurationMs?: number;
}

type Verb = readonly [running: string, past: string, infinitive: string];
const verbs: Record<ToolKind, Verb> = {
  read: ['Reading', 'Read', 'read'],
  edit: ['Editing', 'Edited', 'edit'],
  write: ['Writing', 'Wrote', 'write'],
  grep: ['Searching', 'Searched', 'search'],
  glob: ['Finding', 'Found', 'find'],
  list: ['Listing', 'Listed', 'list'],
  'web-search': ['Searching the web', 'Searched the web', 'search'],
  fetch: ['Fetching', 'Fetched', 'fetch'],
  shell: ['Running', 'Ran', 'run'],
  subagent: ['Running', 'Ran', 'run'],
  delegate: ['Delegating', 'Delegated', 'delegate'],
  workflow: ['Starting workflow', 'Started workflow', 'start'],
  artifact: ['Publishing', 'Published', 'publish'],
  'html-preview': ['Publishing', 'Published', 'publish'],
  'artifact-draft': ['Saving draft', 'Saved draft', 'save the draft'],
  'shown-result': ['Showing', 'Showed', 'show'],
  'move-request': ['Suggesting a hand-off', 'Suggested a hand-off', 'suggest a hand-off'],
  'automation-proposal': ['Suggesting an automation', 'Suggested an automation', 'suggest an automation'],
  computer: ['Using', 'Used', 'use'],
  imported: ['Calling', 'Called', 'call'],
  mcp: ['Calling', 'Called', 'call'],
  unknown: ['Calling', 'Called', 'call'],
};

function verbFor(kind: ToolKind, status: ToolStatus): string {
  const [running, past, infinitive] = verbs[kind];
  // Waiting on the viewer, a call is a plain running line: the question is the gate's card, not the row (T1k).
  if (status === 'running' || status === 'awaiting-approval') return running;
  // shadcn's Tool recipe: "Denied …", as plain as a call that ran.
  if (status === 'denied') return `Denied ${running.charAt(0).toLowerCase()}${running.slice(1)}`;
  if (status === 'failed') return `Failed to ${infinitive}${kind === 'web-search' ? ' the web' : ''}`;
  return past;
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function searchReceipt(text: string): string | undefined {
  if (!text) return undefined;
  const files = /^Found (\d+) (file|match)/i.exec(text);
  if (files) return count(Number(files[1]), files[2]!.toLowerCase(), files[2] === 'match' ? 'matches' : 'files');
  if (/^No (?:files|matches) found/i.test(text)) return 'no matches';
  return count(nonBlankLines(text), 'match', 'matches');
}

function globReceipt(text: string): string | undefined {
  if (!text) return undefined;
  return /^No files found/i.test(text) ? 'no files' : count(nonBlankLines(text), 'file');
}

function imagesReceipt(part: ToolPart): string | undefined {
  const images = resultImages(part.result).length;
  return images ? count(images, 'image') : undefined;
}

/** The receipt of a call that finished. */
function doneReceipt(part: ToolPart, kind: ToolKind): string | undefined {
  const { text, truncated } = resolveResultText(part.result);
  const whole = truncated ? '' : text;
  switch (kind) {
    case 'read':
      if (resultImages(part.result).length) return 'image';
      return whole ? count(lineCount(resolveResultText(part.result, printedText).text), 'line') : undefined;
    case 'write': {
      const lines = lineCount(displayLines(part));
      return createsFile(part) ? `new · ${count(lines, 'line')}` : undefined;
    }
    case 'grep':
      return searchReceipt(whole);
    case 'glob':
      return globReceipt(whole);
    case 'list':
      return whole ? count(nonBlankLines(whole), 'entry', 'entries') : undefined;
    case 'shell': {
      if (runsInBackground(part)) return 'in the background';
      const tests = testOutcome(part)?.label;
      if (tests) return tests;
      const code = commandSummary(part) ? undefined : exitCode(part, false);
      return code === undefined ? undefined : `exit ${code}`;
    }
    case 'subagent': {
      const steps = agentSteps(part);
      return steps ? count(steps, 'step') : undefined;
    }
    case 'artifact-draft':
      return savedDraft(part) ? 'private' : undefined;
    default:
      return imagesReceipt(part);
  }
}

function displayLines(part: ToolPart): string {
  const content = record(part.args)?.content;
  return typeof content === 'string' ? content : '';
}

/** Tool calls in a sub-agent's own transcript. */
export function agentSteps(part: ToolPart): number {
  return (part.messages ?? []).reduce(
    (sum, message) => sum + message.content.filter((entry) => entry.type === 'tool-call').length,
    0,
  );
}

/** A failed step's own tests: the command did run, whatever it exited with. */
const failedTests = (part: ToolPart, status: ToolStatus) => {
  const tests = status === 'failed' ? testOutcome(part) : undefined;
  return tests?.state === 'failed' ? tests.label : undefined;
};

const DISK_FULL = /No space left on device|\bENOSPC\b/;

function receipt(part: ToolPart, kind: ToolKind, status: ToolStatus, verb: string): string | undefined {
  if (status === 'failed') {
    const tests = failedTests(part, status);
    if (tests) return tests;
    if (DISK_FULL.test(resolveResultText(part.result).text)) return 'the disk is full';
    const code = kind === 'shell' ? exitCode(part, true) : undefined;
    if (code !== undefined) return `exit ${code}`;
    return verb.startsWith('Failed to ') ? undefined : 'failed';
  }
  if (status === 'success') return doneReceipt(part, kind);
  if (status === 'stopped') return status;
  return status === 'unknown' ? 'no result' : undefined;
}

function diffStats(part: ToolPart, kind: ToolKind, status: ToolStatus): DiffStats | undefined {
  if (status === 'failed' || status === 'denied' || (kind !== 'edit' && kind !== 'write')) return undefined;
  if (kind === 'write' && createsFile(part)) return undefined;
  return resolveToolDiff(kind === 'edit' ? 'Edit' : 'Write', part.args, part.result).stats ?? undefined;
}

const nonnegative = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

function suppliedTiming(value: unknown): ToolTiming | undefined {
  const data = record(value);
  if (!data || !nonnegative(data.startedAt)) return undefined;
  if (data.completedAt === undefined) return { startedAt: data.startedAt };
  if (!nonnegative(data.completedAt) || data.completedAt < data.startedAt) return undefined;
  return { startedAt: data.startedAt, completedAt: data.completedAt };
}

export interface ToolRowOptions {
  /** Name a bare command line by what it does: a touch screen has no room for the line itself. */
  readonly describeCommands?: boolean;
}

type Summary = ReturnType<typeof commandSummary>;

/** A command's words in its row; its command line stays in the row's body. */
function shellWords(part: ToolPart, status: ToolStatus, summary: Summary, options: ToolRowOptions) {
  // Not where the viewer decides on it: an approval is given to the command itself.
  if (status === 'awaiting-approval' || status === 'denied') return undefined;
  const described = status === 'running' || !summary ? describedWords(part) : undefined;
  if (described || summary || !options.describeCommands) return described;
  return commandWords(argText(part, 'command') || argText(part, 'input'));
}

export function toolRowFacts(part: ToolPart, status: ToolStatus, options: ToolRowOptions = {}): ToolRowFacts {
  const kind = toolKind(part.toolName);
  const summary = kind === 'shell' ? commandSummary(part) : undefined;
  // Codex names what a command read, searched or listed; its row says so.
  const spoken = summary && status !== 'failed' ? summary.kind : kind;
  const reported = record(part.providerMetadata?.codex)?.reportedDurationMs;
  // A command that says what it is for is named by that, not by its command line, which the row's body shows.
  const described = kind === 'shell' ? shellWords(part, status, summary, options) : undefined;
  const own = computerWords(part, status) ?? credentialWords(part, status);
  const words = own ?? described;
  const verb =
    words?.verb ??
    (kind === 'subagent' ? agentName(part) : verbFor(spoken, failedTests(part, status) ? 'success' : status));
  return {
    kind,
    status,
    ...toolTarget(part),
    verb,
    ...(words && { target: words.target, mono: false, where: undefined }),
    ...(kind === 'subagent' && { strong: true }),
    receipt: own?.receipt ?? receipt(part, kind, status, verb),
    diff: diffStats(part, kind, status),
    timing: suppliedTiming(part.timing),
    ...(status !== 'running' && nonnegative(reported) && { reportedDurationMs: reported }),
  };
}

/** "Ran cargo test": the row's name for assistive tech and tooltips. */
export function rowName({ verb, target, where }: Pick<ToolRowFacts, 'verb' | 'target' | 'where'>): string {
  return displayText([verb, target, where].filter(Boolean).join(' '));
}
