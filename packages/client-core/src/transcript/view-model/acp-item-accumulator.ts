// ACP patches distinguish omitted fields (keep), null (clear), and values (replace).
// With itemCreationMarkers enabled, a patch without a creation marker cannot introduce an item.
import { mergeOrderedRecords } from './merge-ordered-records';
import type {
  ContentBlock,
  SessionState as AcpTurnState,
  SessionUpdate,
  ToolCallContent,
  UsageUpdate,
} from '@qlan-ro/mainframe-types';
import {
  appendBlock,
  APPLIED,
  APPLIED_CREATED,
  IGNORED,
  isCreationFrame,
  NEEDS_REPLAY,
  patchField,
  type AccumulatedItem,
  type AccumulatedItemRole,
  type AccumulatedMessageItem,
  type AccumulatedThoughtItem,
  type AccumulatedToolCallItem,
  type AccumulatorItemOrigin,
  type AcpItemAccumulatorOptions,
  type ApplyOutcome,
  emptyToolCall,
  patchedToolCall,
  updateTarget,
} from './accumulated-item';

export type {
  AccumulatedItem,
  AccumulatedItemRole,
  AccumulatedMessageItem,
  AccumulatedThoughtItem,
  AccumulatedToolCallItem,
  AccumulatorItemOrigin,
  AcpItemAccumulatorOptions,
  ApplyOutcome,
} from './accumulated-item';

/** Trimmed ids remembered so late updates to them are dropped. */
const DROPPED_CAP = 2000;

export class AcpItemAccumulator {
  private readonly items = new Map<string, AccumulatedItem>();
  private order: string[] = [];
  private readonly dropped = new Set<string>();
  private turnState: AcpTurnState | null = null;
  private usage: UsageUpdate | null = null;
  private readonly strictCreation: boolean;
  private replaying = false;

  constructor(options: AcpItemAccumulatorOptions = {}) {
    this.strictCreation = options.strictCreation ?? false;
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

  setReplaying(value: boolean): void {
    this.replaying = value;
  }

  private page(updates: SessionUpdate[]): AcpItemAccumulator {
    const page = new AcpItemAccumulator({ strictCreation: this.strictCreation });
    page.setReplaying(true);
    for (const update of updates) {
      if (page.apply(update).kind === 'needs-replay') throw new Error('Incomplete history page');
    }
    return page;
  }

  private adopt(page: AcpItemAccumulator): AccumulatedItem[] {
    const incoming = page.itemsInOrder.filter((item) => !this.items.has(item.id));
    for (const item of incoming) {
      this.items.set(item.id, item);
      this.dropped.delete(item.id);
    }
    return incoming;
  }

  prepend(updates: SessionUpdate[]): AccumulatedItem[] {
    const page = this.page(updates);
    const incoming = this.adopt(page);
    const pageIds = page.itemsInOrder.map((item) => item.id);
    const shared = new Set(pageIds);
    this.order = pageIds.concat(this.order.filter((id) => !shared.has(id)));
    return incoming;
  }

  append(updates: SessionUpdate[], refresh = false): AccumulatedItem[] {
    const page = this.page(updates);
    const incoming = this.adopt(page);
    if (refresh) {
      const records = page.itemsInOrder;
      this.order = mergeOrderedRecords(this.itemsInOrder, records).map(({ id }) => id);
      for (const item of records) this.items.set(item.id, item);
    } else {
      for (const item of incoming) this.order.push(item.id);
    }
    return incoming;
  }

  insertBefore(before: string, updates: SessionUpdate[]): { floor?: string; overlaps: boolean } {
    const page = this.page(updates);
    const incoming = this.adopt(page);
    const anchor = this.items.get(before)!;
    this.order = mergeOrderedRecords(this.itemsInOrder, [...page.itemsInOrder, anchor]).map(({ id }) => id);
    return { floor: page.order[0], overlaps: incoming.length < page.order.length };
  }

  has(id: string): boolean {
    return this.items.has(id);
  }

  trimBefore(id: string): string[] {
    const at = this.order.indexOf(id);
    if (at <= 0) return [];
    const gone = this.order.splice(0, at);
    for (const goneId of gone) {
      this.items.delete(goneId);
      this.dropped.add(goneId);
    }
    for (const old of this.dropped) {
      if (this.dropped.size <= DROPPED_CAP) break;
      this.dropped.delete(old);
    }
    return gone;
  }

  // Trimmed history can be paged back in, so these IDs never enter the dropped set.
  trimFrom(id: string): string[] {
    const at = this.order.indexOf(id);
    if (at < 0) return [];
    const gone = this.order.splice(at);
    for (const goneId of gone) this.items.delete(goneId);
    return gone;
  }

  reset(): void {
    this.dropped.clear();
    this.items.clear();
    this.order.length = 0;
    this.turnState = null;
    this.usage = null;
  }

  apply(update: SessionUpdate): ApplyOutcome {
    const target = updateTarget(update);
    if (target !== undefined && this.dropped.has(target)) return IGNORED;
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
        return APPLIED;
      case 'usage_update':
        this.usage = update;
        return APPLIED;
    }
  }

  private ensureOrdered(id: string): void {
    if (!this.items.has(id)) this.order.push(id);
  }

  /** `origin` for a freshly created item — unset in legacy mode, else driven by the `replaying` flag at creation time. */
  private originForCreate(): AccumulatorItemOrigin | undefined {
    if (!this.strictCreation) return undefined;
    return this.replaying ? 'replay' : 'live';
  }

  private applyChunk(
    id: string,
    role: AccumulatedItemRole,
    isThought: boolean,
    content: ContentBlock,
    meta: Record<string, unknown> | null | undefined,
  ): ApplyOutcome {
    const existed = this.items.has(id);
    // Chunks never carry the creation marker (only `create_update` does), so
    // in strict mode a chunk can only ever extend an already-known item.
    if (this.strictCreation && !existed) return NEEDS_REPLAY;

    this.ensureOrdered(id);
    const prior = this.items.get(id);
    const priorContent = prior && prior.kind !== 'tool-call' ? prior.content : [];
    const priorMeta = prior && prior.kind !== 'tool-call' ? prior.meta : undefined;
    const priorOrigin = prior && prior.kind !== 'tool-call' ? prior.origin : undefined;
    const blocks = appendBlock(priorContent, content);
    const origin = existed ? priorOrigin : this.originForCreate();
    const item: AccumulatedMessageItem | AccumulatedThoughtItem = isThought
      ? { kind: 'thought', id, content: blocks, meta: patchField(priorMeta, meta), origin }
      : { kind: 'message', id, role, content: blocks, meta: patchField(priorMeta, meta), origin };
    this.items.set(id, item);
    return existed ? APPLIED : APPLIED_CREATED;
  }

  private applyUpsert(
    id: string,
    role: AccumulatedItemRole,
    isThought: boolean,
    content: ContentBlock[] | null | undefined,
    meta: Record<string, unknown> | null | undefined,
  ): ApplyOutcome {
    const existed = this.items.has(id);
    // The clear frame is empty content AND an explicit `_meta: null` — the
    // exact shape the daemon's `clear_update` (session_state.rs) sends and
    // nothing else does. Empty content alone is not enough: a skill-loaded
    // or compaction pill is a real item whose whole payload is its meta.
    // Checked BEFORE ensureOrdered so an aborted partial stream that was
    // never ordered leaves no blank bubble above the real answer.
    if (content !== undefined && content !== null && content.length === 0 && meta === null) {
      if (!existed) return IGNORED;
      this.items.delete(id);
      const index = this.order.indexOf(id);
      if (index !== -1) this.order.splice(index, 1);
      return APPLIED;
    }

    // Strict mode: an unknown id needs the creation marker to become a
    // visible item at all. A known id is patched the same way regardless —
    // a marked re-create of a known id (D4's mid-replay continuation) just
    // replaces it in place through the ordinary patch-field grammar below,
    // because a creation frame always carries full content and meta.
    if (this.strictCreation && !existed && !isCreationFrame(meta)) return NEEDS_REPLAY;

    this.ensureOrdered(id);
    const prior = this.items.get(id);
    const priorContent = prior && prior.kind !== 'tool-call' ? prior.content : [];
    const priorMeta = prior && prior.kind !== 'tool-call' ? prior.meta : undefined;
    const priorOrigin = prior && prior.kind !== 'tool-call' ? prior.origin : undefined;
    const blocks = content === undefined ? priorContent : (content ?? []);
    const origin = existed ? priorOrigin : this.originForCreate();
    const item: AccumulatedMessageItem | AccumulatedThoughtItem = isThought
      ? { kind: 'thought', id, content: blocks, meta: patchField(priorMeta, meta), origin }
      : { kind: 'message', id, role, content: blocks, meta: patchField(priorMeta, meta), origin };
    this.items.set(id, item);
    return existed ? APPLIED : APPLIED_CREATED;
  }

  private applyToolCallUpdate(update: Extract<SessionUpdate, { sessionUpdate: 'tool_call_update' }>): ApplyOutcome {
    const id = update.toolCallId;
    const existed = this.items.has(id);
    if (this.strictCreation && !existed && !isCreationFrame(update._meta)) return NEEDS_REPLAY;

    this.ensureOrdered(id);
    const prior = this.items.get(id);
    const priorToolCall = prior?.kind === 'tool-call' ? prior : undefined;
    const origin = existed ? priorToolCall?.origin : this.originForCreate();
    const item = patchedToolCall(id, priorToolCall, update, origin);
    this.items.set(id, item);
    return existed ? APPLIED : APPLIED_CREATED;
  }

  private applyToolCallContentChunk(id: string, content: ToolCallContent): ApplyOutcome {
    const existed = this.items.has(id);
    // A content chunk never carries the creation marker either.
    if (this.strictCreation && !existed) return NEEDS_REPLAY;

    this.ensureOrdered(id);
    const prior = this.items.get(id);
    const priorToolCall = prior?.kind === 'tool-call' ? prior : undefined;
    const origin = existed ? priorToolCall?.origin : this.originForCreate();
    const item: AccumulatedToolCallItem = {
      ...emptyToolCall(id, priorToolCall),
      content: [...(priorToolCall?.content ?? []), content],
      origin,
    };
    this.items.set(id, item);
    return existed ? APPLIED : APPLIED_CREATED;
  }
}
