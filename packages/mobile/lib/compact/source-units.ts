import type { DisplayContent, DisplayMessage } from '@qlan-ro/mainframe-types';
import { compactOf, contentKeys, segmentActivityOf } from '../acp/segment-activity';
import { sourceIdentity, type NativePartSource } from '../acp/presentation-sources';
import type { CompactPart, CompactToolPart } from './types';
import { isFullCard, toolKind } from './tool-kind';
import { resolveToolStatus } from './tool-status';
import { turnKey, type SourceUnit, type TurnScope } from './turn-types';

type ToolCallBlock = Extract<DisplayContent, { type: 'tool_call' }>;
type TaskGroupBlock = Extract<DisplayContent, { type: 'task_group' }>;

function protectedPart(part: CompactPart, scope: TurnScope): boolean {
  if (part.type === 'text' || part.type === 'reasoning') return false;
  if (part.type !== 'tool-call') return true;
  const status = resolveToolStatus(part, scope.pendingToolIds);
  return (
    isFullCard(part.toolName) ||
    (toolKind(part.toolName) === 'subagent' && status === 'running') ||
    status === 'awaiting-approval' ||
    status === 'unknown'
  );
}

function toolPart(block: ToolCallBlock, live: boolean): CompactToolPart {
  return {
    type: 'tool-call',
    toolCallId: block.id,
    toolName: block.name,
    args: block.input ?? {},
    result: block.result,
    status: compactOf(block)?.status,
    timing: block.timing,
    codex: block.commandExecution,
    live,
  };
}
function subagentPart(block: TaskGroupBlock, live: boolean): CompactToolPart {
  return {
    type: 'tool-call',
    toolCallId: block.agentId,
    toolName: 'Task',
    args: block.taskArgs ?? {},
    result: block.result,
    status: compactOf(block)?.status,
    timing: block.timing,
    live,
  };
}

interface Draft {
  readonly block: DisplayContent;
  readonly blockKey: string;
  readonly part: CompactPart;
  readonly source?: NativePartSource;
}

/** The text a source covers, or the whole text of a block no source slices. */
function textDrafts(block: DisplayContent, blockKey: string, type: 'text' | 'reasoning', text: string): Draft[] {
  const sources = compactOf(block)?.sources;
  const streaming = segmentActivityOf(block)?.streaming === true;
  if (!sources?.length) return [{ block, blockKey, part: { type, text, running: streaming } }];
  return sources.map((source, slice) => ({
    block,
    blockKey: `${blockKey}#${slice}`,
    part: {
      type,
      text: text.slice(source.startUtf16, source.endUtf16),
      running: source.streaming === true,
    },
    source,
  }));
}

function draftsOf(block: DisplayContent, blockKey: string, live: boolean): Draft[] {
  switch (block.type) {
    case 'text':
      return textDrafts(block, blockKey, 'text', block.text);
    case 'thinking':
      return textDrafts(block, blockKey, 'reasoning', block.thinking);
    case 'image':
      return [{ block, blockKey, part: { type: 'image' }, source: compactOf(block)?.sources?.[0] }];
    case 'tool_call':
      return block.category === 'hidden'
        ? []
        : [{ block, blockKey, part: toolPart(block, live), source: compactOf(block)?.sources?.[0] }];
    case 'tool_group':
      return block.calls.flatMap((call) => draftsOf(call, blockKey, live));
    case 'task_group':
      return [{ block, blockKey, part: subagentPart(block, live), source: compactOf(block)?.sources?.[0] }];
    case 'error':
      return [{ block, blockKey, part: { type: 'other' } }];
    default:
      // Skill, compaction and provider-switch leaves have their own transcript rows, and the plain
      // transcript draws nothing for the rest.
      return [];
  }
}

function unit(draft: Draft, messageId: string, scope: TurnScope): SourceUnit {
  const { block, blockKey, part, source } = draft;
  const context = source?.presentation;
  const protectedUnit = protectedPart(part, scope);
  const final =
    part.type === 'text' && !!part.text.trim() && context?.phase === 'final_answer' && context.finalEligible;
  const work =
    !!context && !protectedUnit && (part.type === 'reasoning' || ['work', 'commentary'].includes(context.phase ?? ''));
  return {
    rootThreadId: scope.rootThreadId,
    ancestors: scope.ancestors,
    key: JSON.stringify([
      scope.rootThreadId,
      scope.ancestors,
      messageId,
      part.type === 'tool-call' ? `tool:${part.toolCallId}` : blockKey,
      source ? sourceIdentity(source) : 'unmapped',
    ]),
    messageId,
    blockKey,
    block,
    part,
    source,
    presentation: context,
    sourceMessageId: source?.sourceMessageId,
    sourceBlockIndex: source?.sourceBlockIndex,
    turnKey: context ? turnKey(scope, context) : undefined,
    work,
    final,
    protected: protectedUnit,
    boundary: part.type === 'text' && !part.text.trim(),
  };
}

/**
 * The units an assistant message shows, in order: one per block, one per slice of a block the provider
 * split, one per call of a tool group. Block keys come from the transcript's stable content keys, so a
 * unit keeps its identity when an older page of the turn is loaded in front of it.
 */
export function contentUnits(
  messageId: string,
  content: readonly DisplayContent[],
  scope: TurnScope,
  live: boolean,
  interrupted = false,
): SourceUnit[] {
  const keys = contentKeys(content as DisplayContent[]);
  const drafts = content.flatMap((block, index) => draftsOf(block, String(keys[index]), live));
  return (interrupted ? markStopped(drafts) : drafts).map((draft) => unit(draft, messageId, scope));
}

/**
 * The calls a Stop cut short. The daemon ends the call that was running as `failed`, with nothing that tells
 * it from a real failure, so the turn's own report (cancelled) is what says so: the trailing calls that did
 * not complete were stopped, and a failure followed by successful work stays a failure.
 */
function markStopped(drafts: Draft[]): Draft[] {
  const result = [...drafts];
  for (let i = result.length - 1; i >= 0; i--) {
    const part = result[i]!.part;
    if (part.type !== 'tool-call') continue;
    if (part.status === 'completed') break;
    result[i] = { ...result[i]!, part: { ...part, status: 'cancelled' } };
  }
  return result;
}

/** A turn is stopped when the daemon said so, or the provider's own context for it is cancelled. */
function wasStopped(message: DisplayMessage): boolean {
  if (message.metadata?.interrupted === true) return true;
  return message.content.some((block) => compactOf(block)?.sources?.some((s) => s.presentation.state === 'cancelled'));
}

export function messageSourceUnits(message: DisplayMessage, scope: TurnScope, live: boolean): SourceUnit[] {
  return message.type === 'assistant'
    ? contentUnits(message.id, message.content, scope, live, wasStopped(message))
    : [];
}
