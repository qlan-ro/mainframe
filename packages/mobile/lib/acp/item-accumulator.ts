/**
 * Client-side mirror of the daemon's per-session diff engine: applies a
 * stream of `SessionUpdate` notifications into stable-id-addressed items.
 * Patch-field semantics match the wire grammar: a field absent from the JSON
 * leaves the value unchanged, `null` clears it, a value replaces it. A chunk
 * appends to a message's block list (coalescing text into a trailing text
 * block); an upsert replaces the whole list.
 */
import type {
  ContentBlock,
  SessionState as AcpTurnState,
  SessionUpdate,
  ToolCallContent,
  UsageUpdate,
} from '@qlan-ro/mainframe-types';

import type { AccumulatedItem, AccumulatedItemRole, AccumulatedToolCallItem } from './accumulated-item';
import { isItemCreation, isItemRemoval, itemIdOf, withoutCreationMarker } from './item-creation';
export type {
  AccumulatedItem,
  AccumulatedItemRole,
  AccumulatedMessageItem,
  AccumulatedThoughtItem,
  AccumulatedToolCallItem,
} from './accumulated-item';

export interface ApplyResult {
  changed: boolean;
  created: boolean;
  needsReplay: boolean;
}

function appendBlock(blocks: ContentBlock[], incoming: ContentBlock): ContentBlock[] {
  const tail = blocks[blocks.length - 1];
  if (incoming.type === 'text' && tail?.type === 'text') {
    return [...blocks.slice(0, -1), { ...tail, text: tail.text + incoming.text }];
  }
  return [...blocks, incoming];
}

/** `undefined` = leave unchanged, `null` = clear, value = replace. */
function patchField<T>(current: T | undefined, incoming: T | null | undefined): T | undefined {
  if (incoming === undefined) return current;
  return incoming === null ? undefined : incoming;
}

type ToolCallUpdate = Extract<SessionUpdate, { sessionUpdate: 'tool_call_update' }>;

export class AcpItemAccumulator {
  private readonly items = new Map<string, AccumulatedItem>();
  private order: string[] = [];
  private turnState: AcpTurnState | null = null;
  private usage: UsageUpdate | null = null;
  private replaying = false;
  private strictCreation: boolean;

  constructor(options: { strictCreation?: boolean } = {}) {
    this.strictCreation = options.strictCreation === true;
  }

  setStrictCreation(enabled: boolean): void {
    this.strictCreation = enabled;
  }
  setReplaying(replaying: boolean): void {
    this.replaying = replaying;
  }

  private originOf(id: string): 'live' | 'replay' {
    return this.items.get(id)?.origin ?? (this.replaying ? 'replay' : 'live');
  }

  get itemsInOrder(): AccumulatedItem[] {
    return this.order.map((id) => this.items.get(id)!);
  }

  get latestTurnState(): AcpTurnState | null {
    return this.turnState;
  }

  get latestUsage(): UsageUpdate | null {
    return this.usage;
  }

  has(id: string): boolean {
    return this.items.has(id);
  }

  get size(): number {
    return this.order.length;
  }

  /**
   * Inserts an older history page ahead of everything held. The page is built
   * off to the side first, so a page that names an item it never created
   * (`needs-replay`) throws before this accumulator changes. Items already
   * held keep their content: a held item is newer than the page. They take the
   * page's position, though: an item-bounded page re-sends the task cards that
   * parent its children as context, and such a card belongs ahead of the
   * earlier children the page adds and the later ones already held.
   * Returns the items that were added.
   */
  prepend(updates: SessionUpdate[]): AccumulatedItem[] {
    const page = new AcpItemAccumulator({ strictCreation: this.strictCreation });
    page.setReplaying(true);
    for (const update of updates) {
      if (page.apply(update).needsReplay) throw new Error('Incomplete history page');
    }
    const incoming = page.itemsInOrder.filter((item) => !this.items.has(item.id));
    for (const item of incoming) this.items.set(item.id, item);
    const pageIds = page.itemsInOrder.map((item) => item.id);
    const shared = new Set(pageIds);
    this.order = pageIds.concat(this.order.filter((id) => !shared.has(id)));
    return incoming;
  }

  /** Position of an item in transcript order, or -1 when it is not held. */
  indexOf(id: string): number {
    return this.items.has(id) ? this.order.indexOf(id) : -1;
  }

  reset(): void {
    this.items.clear();
    this.order.length = 0;
    this.turnState = null;
    this.usage = null;
  }

  apply(update: SessionUpdate): ApplyResult {
    const id = itemIdOf(update);
    const existing = id !== undefined && this.items.has(id);
    if (id !== undefined && isItemRemoval(update)) {
      this.remove(id);
      return { changed: existing, created: false, needsReplay: false };
    }
    if (id !== undefined && !existing && this.strictCreation && !isItemCreation(update)) {
      return { changed: false, created: false, needsReplay: true };
    }
    this.applyAccepted(update);
    return { changed: true, created: id !== undefined && !existing, needsReplay: false };
  }

  private applyAccepted(update: SessionUpdate): void {
    switch (update.sessionUpdate) {
      case 'user_message_chunk':
        return this.applyChunk(update.messageId, 'user', false, update.content, update._meta);
      case 'agent_message_chunk':
        return this.applyChunk(update.messageId, 'agent', false, update.content, update._meta);
      case 'agent_thought_chunk':
        return this.applyChunk(update.messageId, 'agent', true, update.content, update._meta);
      case 'user_message':
        return this.applyUpsert(update.messageId, 'user', false, update.content, update._meta);
      case 'agent_message':
        return this.applyUpsert(update.messageId, 'agent', false, update.content, update._meta);
      case 'agent_thought':
        return this.applyUpsert(update.messageId, 'agent', true, update.content, update._meta);
      case 'tool_call_update':
        return this.applyToolCallUpdate(update);
      case 'tool_call_content_chunk':
        return this.applyToolCallContentChunk(update.toolCallId, update.content);
      case 'state_update':
        this.turnState = update;
        return;
      case 'usage_update':
        this.usage = update;
        return;
    }
  }

  private ensureOrdered(id: string): void {
    if (!this.items.has(id)) this.order.push(id);
  }

  private remove(id: string): void {
    if (!this.items.delete(id)) return;
    const index = this.order.indexOf(id);
    if (index !== -1) this.order.splice(index, 1);
  }

  private priorBlocks(id: string): { content: ContentBlock[]; meta?: Record<string, unknown> } {
    const prior = this.items.get(id);
    if (!prior || prior.kind === 'tool-call') return { content: [] };
    return { content: prior.content, meta: prior.meta };
  }

  private setMessage(
    id: string,
    role: AccumulatedItemRole,
    isThought: boolean,
    content: ContentBlock[],
    meta: Record<string, unknown> | undefined,
  ): void {
    const shared = { id, content, meta: withoutCreationMarker(meta), origin: this.originOf(id) };
    this.items.set(id, isThought ? { ...shared, kind: 'thought' } : { ...shared, kind: 'message', role });
  }

  private applyChunk(
    id: string,
    role: AccumulatedItemRole,
    isThought: boolean,
    content: ContentBlock,
    meta: Record<string, unknown> | null | undefined,
  ): void {
    this.ensureOrdered(id);
    const prior = this.priorBlocks(id);
    this.setMessage(id, role, isThought, appendBlock(prior.content, content), patchField(prior.meta, meta));
  }

  private applyUpsert(
    id: string,
    role: AccumulatedItemRole,
    isThought: boolean,
    content: ContentBlock[] | null | undefined,
    meta: Record<string, unknown> | null | undefined,
  ): void {
    this.ensureOrdered(id);
    const prior = this.priorBlocks(id);
    const blocks = content === undefined ? prior.content : (content ?? []);
    this.setMessage(id, role, isThought, blocks, patchField(prior.meta, meta));
  }

  private priorToolCall(id: string): AccumulatedToolCallItem | undefined {
    const prior = this.items.get(id);
    return prior?.kind === 'tool-call' ? prior : undefined;
  }

  private applyToolCallUpdate(update: ToolCallUpdate): void {
    const id = update.toolCallId;
    this.ensureOrdered(id);
    const prior = this.priorToolCall(id);
    this.items.set(id, {
      kind: 'tool-call',
      id,
      origin: this.originOf(id),
      title: patchField(prior?.title, update.title),
      toolKind: patchField(prior?.toolKind, update.kind),
      status: patchField(prior?.status, update.status),
      content: patchField(prior?.content, update.content) ?? [],
      locations: patchField(prior?.locations, update.locations),
      rawInput: patchField(prior?.rawInput, update.rawInput),
      rawOutput: patchField(prior?.rawOutput, update.rawOutput),
      meta: withoutCreationMarker(patchField(prior?.meta, update._meta)),
    });
  }

  private applyToolCallContentChunk(id: string, content: ToolCallContent): void {
    this.ensureOrdered(id);
    const prior = this.priorToolCall(id);
    this.items.set(id, {
      kind: 'tool-call',
      id,
      origin: this.originOf(id),
      ...prior,
      content: [...(prior?.content ?? []), content],
    });
  }
}
