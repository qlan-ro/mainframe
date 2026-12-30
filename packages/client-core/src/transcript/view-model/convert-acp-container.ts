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
import type { ItemMeta, TurnItemMeta } from '@qlan-ro/mainframe-types';
import type { ContentBlock } from '@qlan-ro/mainframe-types';
import { keyOf, type AccumulatedItem, type EntityKey } from './acp-item-accumulator';
import { type ContentPart, ensureNonEmpty, toJsonArgs } from './content';
import { convertUserContainer } from './convert-acp-user';
import { errorContainer, systemContainer } from './convert-acp-system';
import { keptParts } from './item-parts-cache';
import type { MainframeMessageMeta } from './message-meta';
import type { TranscriptMessage, TranscriptMessageLike } from './transcript-message';
import { toolCallResult } from './tool-call-result';
import { mapPresentationSources } from './transcript-presentation';
import { projectToolLifecycle } from './tool-call-lifecycle';

export interface ParsedItem {
  readonly item: AccumulatedItem;
  readonly meta: ItemMeta;
}

export type NormalizeMessages = (messages: TranscriptMessageLike[]) => TranscriptMessage[];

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

/** Text and image blocks become aui parts; audio and resource blocks have no renderer yet. */
function messageParts(
  content: readonly ContentBlock[],
  status: PartStreamStatus | undefined,
  itemId: string,
): ContentPart[] {
  return content.flatMap((block): ContentPart[] => {
    if (block.type === 'text') {
      return [
        { type: 'text', text: block.text, providerMetadata: { mainframe: { itemId } }, ...(status && { status }) },
      ];
    }
    if (block.type === 'image') return [{ type: 'image', image: `data:${block.mimeType};base64,${block.data}` }];
    return [];
  });
}

function textOf(content: readonly ContentBlock[]): string {
  return content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('');
}

import { parseSubagentFact, resumedAgentId, SUBAGENT_PREVIEW_STEPS, subagentPromptId } from './subagent-facts';

function toolPart(parsed: ParsedItem, children: ChildrenMap, normalizeMessages: NormalizeMessages): ContentPart {
  const item = parsed.item as Extract<AccumulatedItem, { kind: 'tool-call' }>;
  // Never the id as a name (D3): a missing title means the daemon hasn't
  // sent one yet, not that the id itself is presentable.
  // Every sub-agent is a `Task` to the renderer, whatever its provider calls it; a Codex one says so in its row.
  const name = item.name ?? item.title;
  const codexAgent = name === 'CollabAgent';
  const result = toolCallResult(item);
  const resumed = name === 'SendMessage' && resumedAgentId(result);
  const toolName = (parsed.meta.subagent || resumed) && !codexAgent ? 'Task' : (name ?? 'Unknown tool');
  const lifecycle = projectToolLifecycle(item.status);
  const toolCallId = parsed.meta.sourceToolCallId ?? item.id;
  const facts = parsed.meta.messageMeta?.subagentFacts as Record<string, unknown> | undefined;
  const subagentFact = parseSubagentFact(facts?.[toolCallId]);
  // A turn row carries a card with its last steps only (todo #467); a client that streamed more draws the same.
  const earlierSteps = parsed.meta.subagentEarlierSteps === true;
  // Refused, not failed: ACP has no status for a call that never ran (#563).
  const denied = parsed.meta.toolDenied === true;
  const mainframe = {
    ...lifecycle,
    ...(subagentFact && { subagentFact }),
    ...(earlierSteps && { earlierSteps }),
    ...(denied && { denied }),
  };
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
      ? { messages: subagentMessages(item, toolCallId, children, normalizeMessages, earlierSteps) }
      : {}),
  };
}

/**
 * Rebuild a subagent transcript from the flat parent relation: the Task's
 * `prompt` arg becomes a leading user turn; the child items (message,
 * thought, tool calls — recursively including nested Tasks) become one
 * assistant message per record of the agent's.
 */
function subagentMessages(
  task: Extract<AccumulatedItem, { kind: 'tool-call' }>,
  toolCallId: string,
  children: ChildrenMap,
  normalizeMessages: NormalizeMessages,
  lastStepsOnly: boolean,
) {
  const likes: TranscriptMessageLike[] = [];
  const input = (task.rawInput ?? {}) as Record<string, unknown>;
  const prompt = typeof input.prompt === 'string' ? input.prompt : undefined;
  if (prompt) {
    likes.push({ role: 'user', id: subagentPromptId(task.id), content: [{ type: 'text', text: prompt }] });
  }

  const records = new Map<string, { id: string; suffix: string; items: ParsedItem[] }>();
  const steps = children.get(task.id) ?? [];
  for (const child of lastStepsOnly ? steps.slice(-SUBAGENT_PREVIEW_STEPS) : steps) {
    const id = child.meta.containerId ?? toolCallId;
    // Steps of no record of their own (a Codex card's, reopened in one parent turn) share the card's container:
    // each later round (`turn.round`) is a message of its own, drafted as the turn it is. A record is one round.
    const round = child.meta.turn?.round;
    const suffix = round && id === toolCallId ? `:round:${round}` : '';
    const record = records.get(id + suffix) ?? { id, suffix, items: [] };
    record.items.push(child);
    records.set(id + suffix, record);
  }
  for (const { id, suffix, items: record } of records.values()) {
    if (id !== toolCallId) {
      likes.push(convertContainer(id, record, children, normalizeMessages, () => new Date(0)));
      continue;
    }
    const { parts, mainframe } = assistantParts(record, children, normalizeMessages);
    likes.push({
      role: 'assistant',
      id: `${task.id}:transcript${suffix}`,
      content: ensureNonEmpty(parts),
      ...(mainframe && { metadata: { custom: { mainframe } } }),
    });
  }
  // Normalized, so blank parts drop with their keys and sources re-indexed.
  return normalizeMessages(likes);
}

function itemParts(
  parsed: ParsedItem,
  children: ChildrenMap,
  normalizeMessages: NormalizeMessages,
): readonly ContentPart[] {
  const { item } = parsed;
  if (item.kind === 'message') return messageParts(item.content, partStatus(parsed), item.id);
  if (item.kind !== 'thought') return [toolPart(parsed, children, normalizeMessages)];
  const status = partStatus(parsed);
  return [{ type: 'reasoning', text: textOf(item.content), ...(status && { status }) }];
}

/** A message names its parts by block, so its text, image and text never share a key. */
const PART_KEY: Partial<Record<AccumulatedItem['kind'], string>> = { thought: 'thought', 'tool-call': 'call' };

/** Items → parts in item order, each named by its item (`partKeys`), plus where each part came from. */
function assistantParts(
  items: readonly ParsedItem[],
  children: ChildrenMap,
  normalizeMessages: NormalizeMessages,
): {
  parts: ContentPart[];
  mainframe: Pick<MainframeMessageMeta, 'partSources' | 'partKeys' | 'partTurns'> | undefined;
  /** True when any part in this container is the one the overlay is currently streaming (D6) — the container's own message `status`. */
  streaming: boolean;
} {
  const partSources = mapPresentationSources(items);
  const parts: ContentPart[] = [];
  const keys: string[] = [];
  const turns: (TurnItemMeta | undefined)[] = [];
  let streaming = false;

  for (const parsed of items) {
    const { item, meta } = parsed;
    if (item.kind !== 'tool-call' && partStatus(parsed)?.type === 'running') streaming = true;
    const added = keptParts(parsed, children, () => itemParts(parsed, children, normalizeMessages));
    parts.push(...added);
    keys.push(...added.map((_, block) => `${item.id}#${PART_KEY[item.kind] ?? block}`));
    turns.push(...added.map(() => meta.turn));
  }

  const mainframe = {
    ...(partSources && { partSources }),
    ...(parts.length > 0 && { partKeys: keys }),
    ...(turns.some(Boolean) && { partTurns: turns }),
  };
  return { parts, mainframe: Object.keys(mainframe).length ? mainframe : undefined, streaming };
}

function assistantContainer(
  items: readonly ParsedItem[],
  children: ChildrenMap,
  normalizeMessages: NormalizeMessages,
  base: { id: string; createdAt: Date },
  turn: TurnItemMeta | undefined,
): TranscriptMessageLike {
  const { parts, mainframe, streaming } = assistantParts(items, children, normalizeMessages);
  const messageMeta = items.find((p) => p.meta.messageMeta)?.meta.messageMeta;
  const mf: MainframeMessageMeta = {
    ...mainframe,
    ...(turn && { turn }),
    ...(typeof messageMeta?.hiddenPromptEvent === 'string' && { hiddenPromptEvent: messageMeta.hiddenPromptEvent }),
  };
  const hasMeta = Object.keys(mf).length > 0;

  return {
    role: 'assistant',
    content: ensureNonEmpty(parts),
    ...base,
    ...(streaming && { status: { type: 'running' } }),
    ...(hasMeta && { metadata: { custom: { mainframe: mf } } }),
  };
}

/**
 * One container's message. Its first item's turn stamp (todo #467) rides the message
 * meta as `turn`: where it sits in its turn, and the turn's facts when it opens it.
 */
export function convertContainer(
  containerId: string,
  items: readonly ParsedItem[],
  children: ChildrenMap,
  normalizeMessages: NormalizeMessages,
  createdAtFor: (key: EntityKey) => Date,
): TranscriptMessageLike {
  const first = items[0]!;
  const timestamp = items.find((p) => p.meta.timestamp)?.meta.timestamp;
  const base = {
    id: containerId,
    createdAt: timestamp ? new Date(timestamp) : createdAtFor(keyOf(first.item)),
  };
  const message = items.find((p) => p.item.kind === 'message');

  const turn = first.meta.turn;
  if (message?.meta.kind === 'system') return systemContainer(items, base, turn);
  if (message?.meta.kind === 'error') return errorContainer(items, base, turn);
  if (message?.item.kind === 'message' && message.item.role === 'user') {
    return convertUserContainer(message.item.content, message.meta.messageMeta, base, turn);
  }
  return assistantContainer(items, children, normalizeMessages, base, turn);
}
