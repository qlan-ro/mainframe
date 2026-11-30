/**
 * One container's `ParsedItem[]` → one `TranscriptMessageLike` — the per-container
 * half of `convert-acp-item.ts`, split out so the entry module can own the
 * container cache that keeps unchanged messages referentially stable across
 * conversions. Pure: the same inputs always produce an equivalent message.
 *
 * Legacy invariants preserved: per-container ≥1-content-part fallback,
 * capture-sentinel image routing + review comments (convert-acp-user.ts),
 * error containers rendering the styled error block, system containers
 * carrying skill/compaction meta. Id-keyed accumulation makes the legacy
 * per-message `uniqueId()` dedup structural: two parts can never share an id
 * because two items cannot.
 */
import type { ItemMeta } from '@qlan-ro/mainframe-types';
import type { ContentBlock } from '@qlan-ro/mainframe-types';
import type { AccumulatedItem } from './acp-item-accumulator';
import { normalizeMessages } from './aui-bridge';
import { type ContentPart, ensureNonEmpty, toJsonArgs } from './content';
import { convertUserContainer } from './convert-acp-user';
import type { MainframeMessageMeta } from './message-meta';
import type { TranscriptMessageLike } from './transcript-message';
import { toolCallResult } from './tool-call-result';
import { mapPresentationSources } from './transcript-presentation';
import { projectToolLifecycle } from './tool-call-lifecycle';

export interface ParsedItem {
  readonly item: AccumulatedItem;
  readonly meta: ItemMeta;
}

export type ChildrenMap = ReadonlyMap<string, readonly ParsedItem[]>;

/** A text/reasoning part's `MessagePartStreamStatus` — undefined means "no opinion" (today's last-part fallback for Codex and pre-partials Claude). */
type PartStreamStatus = { type: 'running' } | { type: 'complete' };

/**
 * D6: `streaming === true` (the item the partial overlay currently backs)
 * always wins and marks the part `running` — including for a replay-origin
 * item, which happens when a mid-turn full replay's overlay text joins a
 * segment that replay just rebuilt (`Accum::claim` extends the tail
 * segment). Otherwise a replay-origin item's parts are `complete`, so the
 * "running, no tokens yet" fallback (`toMessagePartStatus`) never stamps a
 * replayed tail as running and retypes it. An item created live, not
 * streaming, carries no status at all.
 */
function partStatus(parsed: ParsedItem): PartStreamStatus | undefined {
  if (parsed.meta.streaming === true) return { type: 'running' };
  if (parsed.item.origin === 'replay') return { type: 'complete' };
  return undefined;
}

/**
 * Ordered blocks → aui parts: text renders as a text part, image as a native
 * image part carrying the same data URL the legacy converter built.
 */
function messageParts(
  content: readonly ContentBlock[],
  status: PartStreamStatus | undefined,
  itemId: string,
): ContentPart[] {
  return content.map((block) =>
    block.type === 'text'
      ? { type: 'text', text: block.text, providerMetadata: { mainframe: { itemId } }, ...(status && { status }) }
      : { type: 'image', image: `data:${block.mimeType};base64,${block.data}` },
  );
}

function textOf(content: readonly ContentBlock[]): string {
  return content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('');
}

import { parseSubagentFact, resumedAgentId, SUBAGENT_PREVIEW_STEPS, subagentPromptId } from './subagent-facts';

function toolPart(parsed: ParsedItem, children: ChildrenMap): ContentPart {
  const item = parsed.item as Extract<AccumulatedItem, { kind: 'tool-call' }>;
  // Never the id as a name (D3): a missing title means the daemon hasn't
  // sent one yet, not that the id itself is presentable.
  // Every sub-agent is a `Task` to the renderer, whatever its provider calls it; a Codex one says so in its row.
  const codexAgent = item.title === 'CollabAgent';
  const result = toolCallResult(item);
  const resumed = item.title === 'SendMessage' && resumedAgentId(result);
  const toolName = (parsed.meta.subagent || resumed) && !codexAgent ? 'Task' : (item.title ?? 'Unknown tool');
  const lifecycle = projectToolLifecycle(item.status);
  const toolCallId = parsed.meta.sourceToolCallId ?? item.id;
  const facts = parsed.meta.messageMeta?.subagentFacts as Record<string, unknown> | undefined;
  const subagentFact = parseSubagentFact(facts?.[toolCallId]);
  // A turn row carries a card with its last steps only (todo #467); a client that streamed more draws the same.
  const earlierSteps = parsed.meta.subagentEarlierSteps === true;
  const mainframe = { ...lifecycle, ...(subagentFact && { subagentFact }), ...(earlierSteps && { earlierSteps }) };
  return {
    type: 'tool-call',
    toolCallId,
    toolName,
    args: toJsonArgs((item.rawInput ?? {}) as object),
    result,
    ...(parsed.meta.toolCallTiming ? { timing: parsed.meta.toolCallTiming } : {}),
    isError: item.status === 'failed' ? true : undefined,
    ...((Object.keys(mainframe).length > 0 || parsed.meta.commandExecution) && {
      providerMetadata: {
        ...(Object.keys(mainframe).length > 0 && { mainframe }),
        ...(parsed.meta.commandExecution && { codex: parsed.meta.commandExecution }),
      },
    }),
    ...(parsed.meta.subagent || resumed
      ? { messages: subagentMessages(item, toolCallId, children, earlierSteps) }
      : {}),
  };
}

/**
 * Rebuild a subagent transcript from the flat parent relation: the Task's
 * `prompt` arg becomes a leading user turn; the child items (message,
 * thought, tool calls — recursively including nested Tasks) become one
 * assistant turn.
 */
function subagentMessages(
  task: Extract<AccumulatedItem, { kind: 'tool-call' }>,
  toolCallId: string,
  children: ChildrenMap,
  lastStepsOnly: boolean,
) {
  const likes: TranscriptMessageLike[] = [];
  const input = (task.rawInput ?? {}) as Record<string, unknown>;
  const prompt = typeof input.prompt === 'string' ? input.prompt : undefined;
  if (prompt) {
    likes.push({ role: 'user', id: subagentPromptId(task.id), content: [{ type: 'text', text: prompt }] });
  }

  const records = new Map<string, ParsedItem[]>();
  const steps = children.get(task.id) ?? [];
  for (const child of lastStepsOnly ? steps.slice(-SUBAGENT_PREVIEW_STEPS) : steps) {
    const id = child.meta.containerId ?? toolCallId;
    const record = records.get(id) ?? [];
    record.push(child);
    records.set(id, record);
  }
  for (const [id, record] of records) {
    if (id !== toolCallId) {
      likes.push(convertContainer(id, record, children, () => new Date(0)));
      continue;
    }
    const { parts, mainframe } = assistantParts(record, children, true);
    likes.push({
      role: 'assistant',
      id: `${task.id}:transcript`,
      content: ensureNonEmpty(parts),
      ...(mainframe && { metadata: { custom: { mainframe } } }),
    });
  }
  // Normalized, so blank parts drop with their keys and sources re-indexed.
  return normalizeMessages(likes);
}

/** Items → parts in item order, plus where each part came from. */
function assistantParts(
  items: readonly ParsedItem[],
  children: ChildrenMap,
  /** Name every part (`partKeys`), so two copies of a sub-agent's steps can be told apart and joined. */
  keyed = false,
): {
  parts: ContentPart[];
  mainframe: Pick<MainframeMessageMeta, 'partSources' | 'partKeys'> | undefined;
  /** True when any part in this container is the one the overlay is currently streaming (D6) — the container's own message `status`. */
  streaming: boolean;
} {
  const partSources = mapPresentationSources(items);
  const parts: ContentPart[] = [];
  const keys: string[] = [];
  let streaming = false;

  for (const parsed of items) {
    const { item } = parsed;
    if (item.kind === 'message') {
      const status = partStatus(parsed);
      if (status?.type === 'running') streaming = true;
      const added = messageParts(item.content, status, item.id);
      parts.push(...added);
      // One per block: an item's blocks (text, image, text) never share a key.
      keys.push(...added.map((_, block) => `${item.id}#${block}`));
      continue;
    }
    if (item.kind === 'thought') {
      const status = partStatus(parsed);
      if (status?.type === 'running') streaming = true;
      parts.push({ type: 'reasoning', text: textOf(item.content), ...(status && { status }) });
      keys.push(`${item.id}#thought`);
      continue;
    }
    const tool = toolPart(parsed, children);
    parts.push(tool);
    keys.push(`${item.id}#call`);
  }

  const mainframe = {
    ...(partSources && { partSources }),
    ...(keyed && parts.length > 0 && { partKeys: keys }),
  };
  return { parts, mainframe: Object.keys(mainframe).length ? mainframe : undefined, streaming };
}

function assistantContainer(
  items: readonly ParsedItem[],
  children: ChildrenMap,
  base: { id: string; createdAt: Date },
): TranscriptMessageLike {
  const { parts, mainframe, streaming } = assistantParts(items, children);
  const messageMeta = items.find((p) => p.meta.messageMeta)?.meta.messageMeta;
  const costUsd = typeof messageMeta?.cost_usd === 'number' ? messageMeta.cost_usd : undefined;
  const turnMs = typeof messageMeta?.turnDurationMs === 'number' ? messageMeta.turnDurationMs : undefined;

  const mf: MainframeMessageMeta = {
    ...mainframe,
    ...(typeof messageMeta?.turnGroup === 'string' && { turnGroup: messageMeta.turnGroup }),
    ...(typeof messageMeta?.hiddenPromptEvent === 'string' && { hiddenPromptEvent: messageMeta.hiddenPromptEvent }),
    ...(costUsd !== undefined && { cost: costUsd }),
  };
  const timing =
    turnMs !== undefined
      ? { timing: { streamStartTime: 0, totalStreamTime: turnMs, totalChunks: 0, toolCallCount: 0 } as const }
      : {};
  const hasMeta = Object.keys(mf).length > 0 || turnMs !== undefined;

  return {
    role: 'assistant',
    content: ensureNonEmpty(parts),
    ...base,
    ...(streaming && { status: { type: 'running' } }),
    ...(hasMeta && { metadata: { ...timing, custom: { mainframe: mf } } }),
  };
}

function systemContainer(items: readonly ParsedItem[], base: { id: string; createdAt: Date }): TranscriptMessageLike {
  const message = items.find((p) => p.item.kind === 'message');
  const blocks = message && message.item.kind !== 'tool-call' ? message.item.content : [];
  const textParts: ContentPart[] = blocks.flatMap((block) =>
    block.type === 'text' && block.text ? [{ type: 'text', text: block.text } as ContentPart] : [],
  );
  const mf: MainframeMessageMeta = {
    ...(message?.meta.isCompacted && { isCompacted: true }),
    ...(message?.meta.compaction && { compaction: message.meta.compaction, actionable: false }),
    ...(message?.meta.actionable === false && { actionable: false }),
    ...(message?.meta.skillLoaded && { skillLoaded: message.meta.skillLoaded }),
    ...(message?.meta.providerSwitch && { providerSwitch: message.meta.providerSwitch }),
  };
  return {
    role: 'system',
    content: ensureNonEmpty(textParts),
    ...base,
    ...(Object.keys(mf).length > 0 && { metadata: { custom: { mainframe: mf } } }),
  };
}

function errorContainer(items: readonly ParsedItem[], base: { id: string; createdAt: Date }): TranscriptMessageLike {
  // A container can hold several message segments, so the marker is looked up
  // across all of them rather than on the first — an error container carries
  // no tool calls today and therefore never segments, but nothing here should
  // depend on that staying true.
  const messages = items.filter((p) => p.item.kind === 'message');
  const blocks = messages.flatMap((p) => (p.item.kind === 'message' ? p.item.content : []));
  const fallback = textOf(blocks).trim();
  const errorText =
    messages.find((p) => p.meta.errorText)?.meta.errorText ?? (fallback.length > 0 ? fallback : 'An error occurred');
  // Keep the text part (≥1-content-part invariant + a11y/fallback); the
  // `errorText` meta drives AssistantMessage's styled error block.
  return {
    role: 'assistant',
    content: [{ type: 'text', text: errorText }],
    ...base,
    metadata: { custom: { mainframe: { errorText } satisfies MainframeMessageMeta } },
  };
}

export function convertContainer(
  containerId: string,
  items: readonly ParsedItem[],
  children: ChildrenMap,
  createdAtFor: (id: string) => Date,
): TranscriptMessageLike {
  const first = items[0]!;
  const timestamp = items.find((p) => p.meta.timestamp)?.meta.timestamp;
  const base = {
    id: containerId,
    createdAt: timestamp ? new Date(timestamp) : createdAtFor(first.item.id),
  };
  const message = items.find((p) => p.item.kind === 'message');

  if (message?.meta.kind === 'system') return systemContainer(items, base);
  if (message?.meta.kind === 'error') return errorContainer(items, base);
  if (message?.item.kind === 'message' && message.item.role === 'user') {
    return convertUserContainer(message.item.content, message.meta.messageMeta, base);
  }
  return assistantContainer(items, children, base);
}
