/**
 * Tool-call half of the item → `DisplayContent` projection: rebuilds the
 * legacy `ToolCallResult` from an item's content entries and folds the
 * daemon's group/subagent relations back into `tool_group` / `task_group`
 * nodes. The inverse of the daemon encoder (`mainframe-acp/src/encoder.rs`).
 */
import type { DisplayContent, ItemMeta, ToolCallResult, ToolKind, ToolResultImage } from '@qlan-ro/mainframe-types';
import { MAINFRAME_META_NAMESPACE, StructuredDiffSchema, TruncationMarkerSchema } from '@qlan-ro/mainframe-types';
import type { AccumulatedToolCallItem } from './accumulated-item';
import { sourceToolCallId } from './parse-item-meta';
import { mapItemSources } from './presentation-sources';
import type { CompactFields } from './segment-activity';

export interface ParsedItem {
  readonly item: import('./accumulated-item').AccumulatedItem;
  readonly meta: ItemMeta;
}

export type ChildrenMap = ReadonlyMap<string, readonly ParsedItem[]>;

export interface ToolProjectionOptions {
  /** The daemon advertised `lazyToolImages`: an image with a reference and no pixels can be fetched. */
  lazyToolImages?: boolean;
}
export type ToolCallNode = Extract<DisplayContent, { type: 'tool_call' }> & { sourceToolCallId?: string };
type ToolCategory = ToolCallNode['category'];

/** `category` never travels on the wire; `kind` is the encoder's lossy image of it. */
function categoryFor(kind: ToolKind | undefined): ToolCategory {
  switch (kind) {
    case 'search':
      return 'explore';
    case 'execute':
      return 'progress';
    case 'think':
      return 'subagent';
    default:
      return 'default';
  }
}

function askUserQuestionOf(meta: unknown): ToolCallResult['askUserQuestion'] {
  const answers = (meta as { askUserQuestion?: unknown } | undefined)?.askUserQuestion;
  return Array.isArray(answers) ? (answers as ToolCallResult['askUserQuestion']) : undefined;
}

/**
 * The images a tool result carries, in order. Inline pixels always show; a
 * reference (empty `data` plus a `uri`) shows only on a connection that
 * negotiated deferred images, and is otherwise dropped rather than fetched.
 */
function resultImages(item: AccumulatedToolCallItem, options: ToolProjectionOptions): ToolResultImage[] {
  const images: ToolResultImage[] = [];
  for (const entry of item.content) {
    if (entry.type !== 'content' || entry.content.type !== 'image') continue;
    const { mimeType, data, uri } = entry.content;
    if (data) images.push({ mediaType: mimeType, data });
    else if (options.lazyToolImages && uri) images.push({ mediaType: mimeType, data: '', uri });
  }
  return images;
}

export function toolCallResult(
  item: AccumulatedToolCallItem,
  options: ToolProjectionOptions = {},
): ToolCallResult | undefined {
  const isError = item.status === 'failed';
  if (item.content.length === 0) return isError ? { content: '', isError } : undefined;
  const textBlocks = item.content.flatMap((entry) =>
    entry.type === 'content' && entry.content.type === 'text' ? [entry.content] : [],
  );
  const result: ToolCallResult = { content: textBlocks.map((b) => b.text).join(''), isError };
  for (const block of textBlocks) {
    const ns = block._meta?.[MAINFRAME_META_NAMESPACE];
    const truncation = TruncationMarkerSchema.safeParse(ns);
    if (truncation.success && truncation.data.truncated) {
      result.truncated = true;
      result.fullBytes = truncation.data.fullBytes;
    }
    const answers = askUserQuestionOf(ns);
    if (answers) result.askUserQuestion = answers;
  }
  const images = resultImages(item, options);
  if (images.length > 0) result.images = images;
  const diff = item.content.find((entry) => entry.type === 'diff');
  const fidelity = diff ? StructuredDiffSchema.safeParse(diff._meta?.[MAINFRAME_META_NAMESPACE]) : undefined;
  if (fidelity?.success) {
    result.structuredPatch = fidelity.data.structuredPatch;
    result.originalFile = fidelity.data.originalFile;
    result.modifiedFile = fidelity.data.modifiedFile;
  }
  return result;
}

function inputOf(item: AccumulatedToolCallItem): Record<string, unknown> {
  const raw = item.rawInput;
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

/** The lifecycle and provider turn context a tool call or subagent carries for the Compact transcript. */
function compactFields(item: AccumulatedToolCallItem, meta: ItemMeta | undefined): CompactFields | undefined {
  const sources = meta ? mapItemSources(item, meta).get(0) : undefined;
  if (item.status === undefined && !sources) return undefined;
  return { ...(item.status !== undefined && { status: item.status }), ...(sources && { sources }) };
}

export function toolCallNode(
  item: AccumulatedToolCallItem,
  options: ToolProjectionOptions = {},
  meta?: ItemMeta,
): ToolCallNode {
  const compact = compactFields(item, meta);
  return {
    type: 'tool_call',
    id: item.id,
    sourceToolCallId: sourceToolCallId(item.meta),
    name: item.title ?? item.id,
    input: inputOf(item),
    category: categoryFor(item.toolKind),
    result: toolCallResult(item, options),
    ...(meta?.toolCallTiming && { timing: meta.toolCallTiming }),
    ...(meta?.commandExecution && { commandExecution: meta.commandExecution }),
    ...(compact && { compact }),
  };
}

/**
 * A subagent launch: the Task tool call plus every item whose
 * `parentToolCallId` names it, projected recursively (nested Tasks included).
 */
export function taskGroupNode(
  item: AccumulatedToolCallItem,
  children: ChildrenMap,
  projectContent: (items: readonly ParsedItem[], children: ChildrenMap) => DisplayContent[],
  options: ToolProjectionOptions = {},
  meta?: ItemMeta,
): DisplayContent {
  const compact = compactFields(item, meta);
  return {
    type: 'task_group',
    agentId: item.id,
    taskArgs: inputOf(item),
    calls: projectContent(children.get(item.id) ?? [], children),
    result: toolCallResult(item, options),
    ...(meta?.toolCallTiming && { timing: meta.toolCallTiming }),
    ...(compact && { compact }),
  } as DisplayContent;
}

/**
 * Consecutive tool-call items sharing a `groupId` collapse into one
 * `tool_group` at the first member's position, mirroring the encoder's
 * in-place flattening. Returns the nodes to append and how many items were consumed.
 */
export function collectToolGroup(
  items: readonly ParsedItem[],
  start: number,
  toNode: (parsed: ParsedItem) => DisplayContent,
): { node: DisplayContent; consumed: number } {
  const first = items[start]!;
  const groupId = first.meta.groupId;
  if (!groupId) return { node: toNode(first), consumed: 1 };
  const calls: DisplayContent[] = [];
  let index = start;
  while (index < items.length) {
    const candidate = items[index]!;
    if (candidate.item.kind !== 'tool-call' || candidate.meta.groupId !== groupId) break;
    calls.push(toNode(candidate));
    index += 1;
  }
  return { node: { type: 'tool_group', calls }, consumed: index - start };
}
