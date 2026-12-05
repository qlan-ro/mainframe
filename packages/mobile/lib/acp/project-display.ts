/**
 * `AccumulatedItem[]` → `DisplayMessage[]`: the inverse of the daemon's
 * encoder, so every existing renderer (MessageList, UserMessage,
 * AssistantMessage, the tool cards) keeps consuming the shape it always
 * did. Items are folded back into their container (`_meta.containerId`),
 * subagent children hang off their parent Task, and queued prompts — which
 * are not transcript items on the facade — are appended as queued user
 * messages so the composer's edit/cancel flow is unchanged.
 */
import type { DisplayContent, DisplayMessage, QueuedMessageRef } from '@qlan-ro/mainframe-types';
import type { AccumulatedItem, AccumulatedToolCallItem } from './item-accumulator';
import { segmentFor, type MobileDisplayContent } from './segment-activity';
import { ProjectionCache } from './projection-cache';
import { mapItemSources } from './presentation-sources';
import { parseProviderSwitchMarker } from '../chat-segments';
import {
  collectToolGroup,
  taskGroupNode,
  toolCallNode,
  type ChildrenMap,
  type ParsedItem,
  type ToolProjectionOptions,
} from './project-tool-call';

export interface ProjectionInput {
  chatId: string;
  items: readonly AccumulatedItem[];
  queued: readonly QueuedMessageRef[];
  /** ISO timestamp fallback for an item whose meta carries none. */
  firstSeenAt: (itemId: string) => string;
  /** The daemon advertised `lazyToolImages`: tool-result images may arrive as references. */
  lazyToolImages?: boolean;
  /**
   * The daemon ended the latest turn `cancelled` (the user pressed Stop). Nothing on the cancelled calls
   * themselves says so: they end `failed` like any other failure. The latest assistant turn is marked.
   */
  interrupted?: boolean;
}

function messageLeaves(parsed: ParsedItem): MobileDisplayContent[] {
  const { item, meta } = parsed;
  if (item.kind === 'tool-call') return [];
  const leaves: MobileDisplayContent[] = [];
  const sources = mapItemSources(item, meta);
  const compactAt = (ordinal: number) => {
    const slices = sources.get(ordinal);
    return slices ? { compact: { sources: slices } } : {};
  };
  if (item.kind === 'thought') {
    const text = item.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    return text
      ? [{ type: 'thinking', thinking: text, segment: segmentFor(item, 0, meta.streaming === true), ...compactAt(0) }]
      : [];
  }
  if (meta.kind === 'error') {
    const fallback = item.content
      .flatMap((b) => (b.type === 'text' ? [b.text] : []))
      .join('')
      .trim();
    return [{ type: 'error', message: meta.errorText ?? (fallback || 'An error occurred') }];
  }
  for (const [ordinal, block] of item.content.entries()) {
    if (block.type === 'text') {
      leaves.push({
        type: 'text',
        text: block.text,
        segment: segmentFor(item, ordinal, meta.streaming === true),
        ...compactAt(ordinal),
      });
    } else leaves.push({ type: 'image', mediaType: block.mimeType, data: block.data, ...compactAt(ordinal) });
  }
  if (meta.skillLoaded) leaves.push({ type: 'skill_loaded', ...meta.skillLoaded });
  if (meta.isCompacted) leaves.push({ type: 'compaction' });
  return leaves;
}

function projectContent(
  items: readonly ParsedItem[],
  children: ChildrenMap,
  options: ToolProjectionOptions,
): DisplayContent[] {
  const content: DisplayContent[] = [];
  const toNode = (parsed: ParsedItem): DisplayContent => {
    const item = parsed.item as AccumulatedToolCallItem;
    return parsed.meta.subagent
      ? taskGroupNode(item, children, (nested, all) => projectContent(nested, all, options), options, parsed.meta)
      : toolCallNode(item, options, parsed.meta);
  };
  let index = 0;
  while (index < items.length) {
    const parsed = items[index]!;
    if (parsed.item.kind !== 'tool-call') {
      content.push(...messageLeaves(parsed));
      index += 1;
      continue;
    }
    const { node, consumed } = collectToolGroup(items, index, toNode);
    content.push(node);
    index += consumed;
  }
  return content;
}

function providerSwitchOf(items: readonly ParsedItem[]) {
  for (const { meta } of items) {
    const marker = parseProviderSwitchMarker(meta.providerSwitch);
    if (marker) return marker;
  }
  return null;
}

function containerType(items: readonly ParsedItem[]): DisplayMessage['type'] {
  if (providerSwitchOf(items)) return 'system';
  const message = items.find((p) => p.item.kind === 'message');
  if (message?.meta.kind === 'system') return 'system';
  if (message?.meta.kind === 'error') return 'error';
  if (message?.item.kind === 'message' && message.item.role === 'user') return 'user';
  return 'assistant';
}

function convertContainer(
  containerId: string,
  items: readonly ParsedItem[],
  children: ChildrenMap,
  context: { chatId: string; timestamp: string; lazyToolImages: boolean },
): DisplayMessage {
  const messageMeta = items.find((p) => p.meta.messageMeta)?.meta.messageMeta;
  const providerSwitch = providerSwitchOf(items);
  const metadata = providerSwitch ? { ...messageMeta, providerSwitch } : messageMeta;
  return {
    id: containerId,
    chatId: context.chatId,
    type: containerType(items),
    content: projectContent(items, children, context),
    timestamp: context.timestamp,
    ...(metadata ? { metadata } : {}),
  };
}

function queuedMessage(ref: QueuedMessageRef, chatId: string, blocked = false): DisplayMessage {
  return {
    id: ref.messageId,
    chatId,
    type: 'user',
    content: [{ type: 'text', text: ref.content }],
    timestamp: ref.timestamp,
    metadata: {
      queued: true,
      ...(ref.attachmentIds?.length ? { queueAttachmentIds: ref.attachmentIds } : {}),
      ...('delivery' in ref && typeof ref.delivery === 'string' ? { queueDelivery: ref.delivery } : {}),
      ...(blocked ? { queueBlocked: true } : {}),
      ...('pauseReason' in ref && typeof ref.pauseReason === 'string' ? { pauseReason: ref.pauseReason } : {}),
      // The provider's background work outlasted the queue's wait: the head offers Send now, not Resume.
      ...('heldByWork' in ref && ref.heldByWork === true ? { queueHeldByWork: true } : {}),
    },
  };
}

/** Marks the latest assistant turn, unless a user message already began the next one. */
function markInterrupted(messages: DisplayMessage[], cache: ProjectionCache): void {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!;
    if (message.type === 'user') return;
    if (message.type !== 'assistant') continue;
    messages[i] = cache.interrupted(message);
    return;
  }
}

export function projectDisplayMessages(input: ProjectionInput, cache = new ProjectionCache()): DisplayMessage[] {
  const children = new Map<string, ParsedItem[]>();
  const containers = new Map<string, ParsedItem[]>();
  for (const item of input.items) {
    const parsed = cache.parse(item);
    const parentId = parsed.meta.parentToolCallId;
    const bucket = parentId !== undefined ? children : containers;
    const key = parentId ?? parsed.meta.containerId ?? item.id;
    const list = bucket.get(key) ?? [];
    list.push(parsed);
    bucket.set(key, list);
  }
  const messages = [...containers.entries()].map(([id, group]) => {
    const timestamp = group.find((p) => p.meta.timestamp)?.meta.timestamp ?? input.firstSeenAt(group[0]!.item.id);
    const context = { chatId: input.chatId, timestamp, lazyToolImages: input.lazyToolImages === true };
    return cache.container(id, group, children, context, () => convertContainer(id, group, children, context));
  });
  if (input.interrupted) markInterrupted(messages, cache);
  // A queued ref is the provisional form of a prompt that is not a transcript item yet. The daemon
  // emits the dequeued prompt's user item under the ref's own id and shrinks the queue a frame later,
  // so in between both exist: the transcript item is the real one and the ref must step aside.
  const queued = input.queued
    .filter((ref) => !('steered' in ref && ref.steered === true) && !containers.has(ref.messageId))
    .sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  const head = queued[0];
  const blocked = !!head && 'delivery' in head && (head.delivery === 'unconfirmed' || head.delivery === 'rejected');
  return [...messages, ...queued.map((ref, index) => queuedMessage(ref, input.chatId, blocked && index > 0))];
}
