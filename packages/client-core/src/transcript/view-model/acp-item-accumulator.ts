// Entities are keyed by (session, entity type, wire ID); every public anchor still takes the wire ID.
// With itemCreationMarkers enabled, a patch without a creation marker cannot introduce an entity.
import type { SessionUpdate } from '@qlan-ro/mainframe-types';
import { mergeOrderedRecords } from './merge-ordered-records';
import {
  APPLIED,
  APPLIED_CREATED,
  IGNORED,
  isCreationFrame,
  renderedItem,
  NEEDS_REPLAY,
  type AccumulatedEntity,
  type AccumulatedItem,
  type AccumulatorItemOrigin,
  type AcpItemAccumulatorOptions,
  type ApplyOutcome,
} from './accumulated-item';
import { AcpSessionState, type SessionStateUpdate, type UsageSnapshot } from './acp-session-state';
import { entityKey, keyOf, updateEntity, type EntityKey } from './entity-key';
import { freshEntity, isClearFrame, nextEntity } from './entity-patches';

export type {
  AccumulatedCompactionItem,
  AccumulatedEntity,
  AccumulatedItem,
  AccumulatedItemRole,
  AccumulatedMessageItem,
  AccumulatedSessionMessageItem,
  AccumulatedThoughtItem,
  AccumulatedToolCallItem,
  AccumulatorItemOrigin,
  AcpItemAccumulatorOptions,
  ApplyOutcome,
} from './accumulated-item';
export { keyOf, type EntityKey } from './entity-key';

/** Trimmed keys remembered so late updates to them are dropped. */
const DROPPED_CAP = 2000;

export class AcpItemAccumulator {
  private readonly entities = new Map<EntityKey, AccumulatedEntity>();
  private order: EntityKey[] = [];
  private readonly dropped = new Set<EntityKey>();
  private readonly strictCreation: boolean;
  private replaying = false;
  /** Plans, commands, configuration, usage, terminals and child sessions of this session. */
  readonly session = new AcpSessionState();

  constructor(options: AcpItemAccumulatorOptions = {}) {
    this.strictCreation = options.strictCreation ?? false;
  }

  /** The entities the transcript renders, in timeline order. */
  get itemsInOrder(): AccumulatedItem[] {
    return rendered(this.entitiesInOrder);
  }

  /** Every timeline entity, including session messages and compactions. */
  get entitiesInOrder(): AccumulatedEntity[] {
    return this.order.map((key) => this.entities.get(key)!);
  }

  get latestTurnState(): SessionStateUpdate | null {
    return this.session.state;
  }

  get latestUsage(): UsageSnapshot | null {
    return this.session.usage;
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

  private adopt(page: AcpItemAccumulator): AccumulatedEntity[] {
    const incoming = page.entitiesInOrder.filter((entity) => !this.entities.has(keyOf(entity)));
    for (const entity of incoming) {
      const key = keyOf(entity);
      this.entities.set(key, entity);
      this.dropped.delete(key);
    }
    return incoming;
  }

  prepend(updates: SessionUpdate[]): AccumulatedItem[] {
    const page = this.page(updates);
    const incoming = this.adopt(page);
    const shared = new Set(page.order);
    this.order = page.order.concat(this.order.filter((key) => !shared.has(key)));
    return rendered(incoming);
  }

  append(updates: SessionUpdate[], refresh = false): AccumulatedItem[] {
    const page = this.page(updates);
    const incoming = this.adopt(page);
    if (refresh) {
      const records = page.entitiesInOrder;
      this.order = mergeOrderedRecords(this.entitiesInOrder, records, keyOf).map(keyOf);
      for (const entity of records) this.entities.set(keyOf(entity), entity);
    } else {
      for (const entity of incoming) this.order.push(keyOf(entity));
    }
    return rendered(incoming);
  }

  /** `before` and the returned `floor` are wire IDs. */
  insertBefore(before: string, updates: SessionUpdate[]): { floor?: string; overlaps: boolean } {
    const page = this.page(updates);
    const incoming = rendered(this.adopt(page)).length;
    const anchor = this.entities.get(this.order[this.indexOf(before)]!)!;
    this.order = mergeOrderedRecords(this.entitiesInOrder, [...page.entitiesInOrder, anchor], keyOf).map(keyOf);
    const first = page.order[0];
    return { floor: first && page.entities.get(first)!.id, overlaps: incoming < page.itemsInOrder.length };
  }

  /** Whether any entity carries this wire ID. */
  has(id: string): boolean {
    return this.indexOf(id) >= 0;
  }

  hasKey(key: EntityKey): boolean {
    return this.entities.has(key);
  }

  get(key: EntityKey): AccumulatedEntity | undefined {
    return this.entities.get(key);
  }

  /** The earliest entity with this wire ID, so a cut never drops a same-ID entity above it. */
  private indexOf(id: string): number {
    return this.order.findIndex((key) => this.entities.get(key)!.id === id);
  }

  trimBefore(id: string): EntityKey[] {
    const at = this.indexOf(id);
    if (at <= 0) return [];
    const gone = this.order.splice(0, at);
    for (const key of gone) {
      this.entities.delete(key);
      this.dropped.add(key);
    }
    for (const old of this.dropped) {
      if (this.dropped.size <= DROPPED_CAP) break;
      this.dropped.delete(old);
    }
    return gone;
  }

  // Trimmed history can be paged back in, so these keys never enter the dropped set.
  trimFrom(id: string): EntityKey[] {
    const at = this.indexOf(id);
    if (at < 0) return [];
    const gone = this.order.splice(at);
    for (const key of gone) this.entities.delete(key);
    return gone;
  }

  reset(): void {
    this.dropped.clear();
    this.entities.clear();
    this.order.length = 0;
    this.session.reset();
  }

  /** `sessionId` scopes the entity when one accumulator holds more than its own session. */
  apply(update: SessionUpdate, sessionId = ''): ApplyOutcome {
    const target = updateEntity(update);
    if (!target) return this.session.apply(update) ? APPLIED : IGNORED;
    const key = entityKey(target.type, target.id, sessionId);
    if (this.dropped.has(key)) return IGNORED;
    const prior = this.entities.get(key);
    // Checked first, so an aborted partial stream that was never ordered leaves no blank bubble.
    if (isClearFrame(update)) return prior ? this.remove(key) : IGNORED;
    if (!prior && this.strictCreation && !createsEntity(update)) return NEEDS_REPLAY;
    const base = prior ?? freshEntity({ ...target, sessionId, origin: this.originForCreate() });
    this.entities.set(key, nextEntity(base, update));
    if (prior) return APPLIED;
    this.order.push(key);
    return APPLIED_CREATED;
  }

  private remove(key: EntityKey): ApplyOutcome {
    if (!this.entities.delete(key)) return IGNORED;
    this.order.splice(this.order.indexOf(key), 1);
    return APPLIED;
  }

  /** `origin` for a freshly created entity: unset in legacy mode, else driven by the `replaying` flag. */
  private originForCreate(): AccumulatorItemOrigin | undefined {
    if (!this.strictCreation) return undefined;
    return this.replaying ? 'replay' : 'live';
  }
}

/** A compaction renders as a marker of another kind, so a rendered item's key may not be its entity's. */
function rendered(entities: readonly AccumulatedEntity[]): AccumulatedItem[] {
  return entities.flatMap((entity) => renderedItem(entity) ?? []);
}

/** Only an upsert stamped by the daemon's `create_update` may introduce an entity in strict mode; chunks never do. */
function createsEntity(update: SessionUpdate): boolean {
  if (update.sessionUpdate.endsWith('_chunk')) return false;
  return isCreationFrame((update as { _meta?: Record<string, unknown> | null })._meta);
}
