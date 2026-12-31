/** A tool call's own words: its target, where it ran and what came back. Pure. */
import {
  parseArtifactCreateResult,
  parseHtmlPreviewRef,
  parseMoveProposeResult,
  parseShownResult,
  proposedAutomationId,
  type ArtifactCreateResult,
  type HtmlPreviewRef,
  type MoveProposeResult,
  type ShownResult,
} from '@qlan-ro/mainframe-types';
import { resumedAgentId } from '../subagent-facts';
import { describeArtifactCall } from '../../tools/cards/artifact-call';
import { extractResultContent, isStructuredResult, resolveResultText, stripErrorXml } from '../../tools/shared/result';
import { summarizeCommandActions } from './command-actions';
import { normalizedPath } from './file-summary';
import { toolKind } from './tool-kind';
import type { ToolPart } from './types';
import { displayText, record } from './values';

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export interface ToolTarget {
  /** Empty when the call names nothing. */
  readonly target: string;
  /** Paths, commands and patterns are set in mono; titles and descriptions are not. */
  readonly mono: boolean;
  readonly where?: string;
}

/** `mcp__claude_ai_github__get_issue` → GitHub-style server and tool names. */
export function mcpName(toolName: string): { server: string; tool: string } {
  const match = /^mcp__(.+?)__(.+)$/.exec(toolName);
  if (!match) return { server: 'mcp', tool: toolName };
  const server = match[1]!.replace(/^claude_ai_/, '').replace(/_/g, ' ');
  return { server: server.charAt(0).toUpperCase() + server.slice(1), tool: match[2]! };
}

/** What Codex reported a command did, when every action is of one kind. */
export function commandSummary(part: ToolPart) {
  return summarizeCommandActions(record(part.providerMetadata?.codex)?.commandActions);
}

export function agentName(part: ToolPart): string {
  if (part.toolName === 'CollabAgent') return displayText(record(part.args)?.agentName) || 'Codex agent';
  return displayText(record(part.args)?.subagent_type) || 'Agent';
}

const SHOWN: Record<string, string> = { change: 'a change', findings: 'the findings', chart: 'a chart' };

const inPath = (path: unknown) => {
  const value = normalizedPath(path);
  return value ? `in ${value}` : undefined;
};
const quoted = (value: string) => (value ? `"${value}"` : '');

export function toolTarget(part: ToolPart): ToolTarget {
  const args = record(part.args) ?? {};
  const mono = (target: string, where?: string): ToolTarget => ({ target, mono: true, where });
  const prose = (target: string, where?: string): ToolTarget => ({ target, mono: false, where });
  const called = (name: string): ToolTarget => {
    if (toolKind(name) !== 'mcp') return mono(name || 'tool');
    const { server, tool } = mcpName(name);
    return mono(tool, `on ${server}`);
  };
  switch (toolKind(part.toolName)) {
    case 'read':
    case 'edit':
    case 'write':
      return mono(normalizedPath(args.file_path ?? args.notebook_path));
    case 'grep':
      return mono(quoted(displayText(args.pattern)), inPath(args.path));
    case 'glob':
      return mono(displayText(args.pattern ?? args.glob), inPath(args.path));
    case 'list':
      return mono(normalizedPath(args.path));
    case 'web-search':
      return mono(quoted(displayText(args.query)));
    case 'fetch':
      return mono(displayText(args.url).replace(/^https?:\/\//, ''));
    case 'shell':
      return mono(commandSummary(part)?.target ?? displayText(args.command ?? args.input));
    case 'subagent':
      return prose(displayText(args.description) || displayText(args.prompt));
    case 'delegate':
      return prose(displayText(args.title) || displayText(args.task) || displayText(args.goal));
    case 'workflow':
      return mono(displayText(args.name ?? args.workflow));
    case 'artifact':
      return prose(describeArtifactCall(args, resolveResultText(part.result).text).label ?? '');
    case 'html-preview':
      return prose(displayText(args.title) || 'HTML preview');
    case 'artifact-draft':
      return prose(displayText(args.title) || 'Private draft');
    case 'shown-result':
      return prose(SHOWN[text(args.kind)] ?? 'a result');
    case 'move-request': {
      const name = displayText(record(args.to)?.name);
      return prose(name && `to ${name}`);
    }
    case 'automation-proposal':
      return prose(displayText(args.name));
    case 'imported':
      return called(displayText(args.tool));
    default:
      return called(displayText(part.toolName));
  }
}

/**
 * The CLI's own words for a command it moved to the background by itself: the
 * call carries no `run_in_background` then.
 */
const BACKGROUNDED =
  /^Command (?:is )?(?:still )?running in (?:the )?background with ID|^Command did not complete within .* and was moved to the background|^Command was (?:automatically |manually )?(?:backgrounded|moved to the background)/i;

/** A part with or without its stream status. */
type LaunchFacts = Pick<ToolPart, 'toolName' | 'args' | 'result'>;

/** A command whose output goes on after its call returned. */
export function runsInBackground(part: LaunchFacts): boolean {
  return (
    record(part.args)?.run_in_background === true || BACKGROUNDED.test(extractResultContent(part.result).trimStart())
  );
}

/** What the CLI answers when it starts an agent in the background: not a result. */
export const agentLaunched = (result: string): boolean =>
  /^(?:Async agent launched|Agent (?:is )?(?:running|started))/i.test(result);

/** Only the first words tell a launch, and this is read for every agent of a turn on every streamed chunk. */
const openingWords = (result: string): string => stripErrorXml(result.slice(0, 200));

/** A call that returned once its work had started: it says nothing of how that went. */
export function launchedOnly(part: LaunchFacts): boolean {
  const kind = toolKind(part.toolName);
  if (kind === 'shell') return runsInBackground(part);
  return (
    kind === 'subagent' &&
    (Boolean(resumedAgentId(part.result)) || agentLaunched(resolveResultText(part.result, openingWords).text))
  );
}

/** The call itself says it failed. */
export const statesFailure = (part: ToolPart): boolean =>
  part.isError === true ||
  record(part.result)?.isError === true ||
  record(part.providerMetadata?.mainframe)?.acpStatus === 'failed';

/** The exit code a command reported. A call that did not fail exited 0; a failed one states its code or stays unknown. */
export function exitCode(part: ToolPart, failed: boolean): number | undefined {
  const output = resolveResultText(part.result).text;
  const stated = /^(?:Exit code|exit)\s+(\d+)\b/im.exec(output.slice(0, 200)) ?? /\bexit\s+(\d+)\s*$/i.exec(output);
  if (stated) return Number(stated[1]);
  return failed || runsInBackground(part) ? undefined : 0;
}

export const nonBlankLines = (value: string): number => value.split('\n').filter((line) => line.trim()).length;

/** Lines of text a file read returned, without the CLI's trailing reminders. */
export function lineCount(value: string): number {
  return value ? value.replace(/\n$/, '').split('\n').length : 0;
}

/** A Write whose file did not exist before. */
export function createsFile(part: ToolPart): boolean {
  if (isStructuredResult(part.result)) return !part.result.originalFile;
  return /^File created successfully/i.test(extractResultContent(part.result));
}

export const argText = (part: ToolPart, key: string): string => text(record(part.args)?.[key]);

/**
 * What a call says it is for ("Print the trace around the two events"), as a row's words: its first word leads,
 * the rest follows. Undefined when the call gives no description.
 */
export function describedWords(part: ToolPart): { verb: string; target: string } | undefined {
  const [first = '', ...rest] = argText(part, 'description').trim().split(/\s+/);
  return first ? { verb: first, target: rest.join(' ') } : undefined;
}

/** The preview an `html_render` call published: a reference in its own result, and none for a failed call. */
export function publishedPreview(part: ToolPart): HtmlPreviewRef | null {
  if (part.isError || part.result === undefined) return null;
  return parseHtmlPreviewRef(resolveResultText(part.result).text);
}

/** The private draft an `artifact_create` call saved: read from its own result, and none for a failed call. */
export function savedDraft(part: ToolPart): ArtifactCreateResult | null {
  if (part.isError || part.result === undefined) return null;
  return parseArtifactCreateResult(resolveResultText(part.result).text);
}

/** Asked for on every streamed chunk, and a call can carry a hundred findings. */
const shownResults = new WeakMap<ToolPart, ShownResult | null>();

/** What a `result_show` call shows, and nothing for a failed call. */
export function shownResult(part: ToolPart): ShownResult | null {
  if (part.isError || part.result === undefined) return null;
  const known = shownResults.get(part);
  if (known !== undefined) return known;
  const shown = parseShownResult(part.args, resolveResultText(part.result).text);
  shownResults.set(part, shown);
  return shown;
}

/** The hand-off a `chat_move_propose` call asked for, and none for a refused one. */
export function proposedMove(part: ToolPart): MoveProposeResult | null {
  if (part.isError || part.result === undefined) return null;
  return parseMoveProposeResult(resolveResultText(part.result).text);
}

/** The proposal an `automation_propose` call recorded, and none for a refused one. */
export function proposedAutomation(part: ToolPart): string | undefined {
  if (part.isError || part.result === undefined) return undefined;
  return proposedAutomationId(resolveResultText(part.result).text);
}
