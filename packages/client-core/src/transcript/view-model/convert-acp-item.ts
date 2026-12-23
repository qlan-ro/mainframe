/**
 * `AccumulatedItem[]` → `TranscriptMessageLike[]` — the ONE message converter
 * (desktop-cutover pass; the legacy `convert-message.ts` is deleted).
 *
 * Reaggregation: the encoder flattens each `DisplayMessage` into items that
 * all carry the container's id in `_meta["_mainframe.dev"].containerId`
 * (`ItemMeta`). This module folds them back into one aui message per
 * container (`convert-acp-container.ts` builds each one) — parts in item
 * order, subagent transcripts rebuilt from the `parentToolCallId` relation
 * into a `Task` tool-call part carrying nested `messages`.
 *
 * **Identity is load-bearing.** A streamed chunk touches one item, but the
 * session plane re-converts the whole accumulator on every frame, and the
 * turn model and the rows (and assistant-ui's store, through the bridge)
 * skip only what kept its object identity. `TranscriptConverter` therefore
 * caches each container's message against the exact item objects it was built
 * from (the accumulator replaces only the item a frame touched), so an
 * untouched container returns the very same `TranscriptMessageLike` — and its
 * parts — as last time. Conversion cost and React work per frame then scale
 * with what changed, not with the transcript's length.
 */
import { MAINFRAME_META_NAMESPACE } from '@qlan-ro/mainframe-types';
import type { AccumulatedItem, EntityKey } from './acp-item-accumulator';
import { entityTypeOf, type EntityType } from './entity-key';
import { convertContainer, type NormalizeMessages, type ChildrenMap, type ParsedItem } from './convert-acp-container';
import { collectDeps, sameDeps } from './item-parts-cache';
import { parseItemMeta } from './parse-item-meta';
import type { TranscriptMessageLike } from './transcript-message';

interface Grouped {
  readonly containers: Map<string, readonly ParsedItem[]>;
  readonly children: ChildrenMap;
}

/** The last conversion, which a frame that only replaces one item is patched into. */
interface Conversion {
  readonly items: readonly AccumulatedItem[];
  readonly grouped: Grouped;
  readonly messages: readonly TranscriptMessageLike[];
}

interface CacheEntry {
  /** Every item object this message was built from — the container's own items and, transitively, its tool calls' children. */
  readonly deps: readonly AccumulatedItem[];
  readonly message: TranscriptMessageLike;
}

/** Which kind keeps the bare wire ID when items of several kinds share one and carry no container. */
const FALLBACK_RANK: Partial<Record<EntityType, number>> = {
  user_message: 0,
  agent_message: 1,
  tool_call: 2,
  agent_thought: 3,
};

function rankOf(item: AccumulatedItem): number {
  return FALLBACK_RANK[entityTypeOf(item)] ?? Number.MAX_SAFE_INTEGER;
}

/** Each wire ID's best-ranked kind among the items that fall back to their own ID as container. */
function fallbackOwners(parsed: readonly ParsedItem[]): Map<string, number> {
  const owners = new Map<string, number>();
  for (const { item, meta } of parsed) {
    if (meta.parentToolCallId !== undefined || meta.containerId !== undefined) continue;
    owners.set(item.id, Math.min(owners.get(item.id) ?? Number.MAX_SAFE_INTEGER, rankOf(item)));
  }
  return owners;
}

function fallbackContainerId(item: AccumulatedItem, owners: ReadonlyMap<string, number>): string {
  return owners.get(item.id) === rankOf(item) ? item.id : `${item.id}#${entityTypeOf(item)}`;
}

/** Where `after` holds another object than `before`, when that is one place; -1 otherwise. */
function onlyReplacement(before: readonly AccumulatedItem[], after: readonly AccumulatedItem[]): number {
  if (before.length !== after.length) return -1;
  let found = -1;
  for (let i = 0; i < after.length; i++) {
    if (before[i] === after[i]) continue;
    if (found >= 0) return -1;
    found = i;
  }
  return found;
}

export class TranscriptConverter {
  /** Items are immutable and replaced on change, so parsed meta can live for the item object's lifetime. */
  private readonly parsed = new WeakMap<AccumulatedItem, ParsedItem>();
  private cache = new Map<string, CacheEntry>();
  private last: Conversion | null = null;

  constructor(private readonly normalizeMessages: NormalizeMessages) {}

  convert(items: readonly AccumulatedItem[], createdAtFor: (key: EntityKey) => Date): TranscriptMessageLike[] {
    const patched = this.patch(items, createdAtFor);
    if (patched) return patched;
    const grouped = this.group(items);
    const { containers, children } = grouped;
    const next = new Map<string, CacheEntry>();
    const messages: TranscriptMessageLike[] = [];
    for (const [containerId, group] of containers) {
      const deps: AccumulatedItem[] = [];
      collectDeps(group, children, deps);
      const prior = this.cache.get(containerId);
      const message =
        prior && sameDeps(prior.deps, deps)
          ? prior.message
          : convertContainer(containerId, group, children, this.normalizeMessages, createdAtFor);
      next.set(containerId, { deps, message });
      messages.push(message);
    }
    // Containers that vanished (a wipe, a replay rebuilding under new item objects) drop out with the old map.
    this.cache = next;
    this.last = { items, grouped, messages };
    return messages;
  }

  /**
   * A streamed chunk replaces one item and moves none, so only its message is converted and nothing is grouped
   * again. A child of a tool call, or an item whose container is not stated, takes the full path.
   */
  private patch(
    items: readonly AccumulatedItem[],
    createdAtFor: (key: EntityKey) => Date,
  ): TranscriptMessageLike[] | null {
    const last = this.last;
    const at = last ? onlyReplacement(last.items, items) : -1;
    if (!last || at < 0) return null;
    const [before, after] = [this.parse(last.items[at]!), this.parse(items[at]!)];
    const { containerId, parentToolCallId } = after.meta;
    if (containerId === undefined || parentToolCallId !== undefined) return null;
    if (before.meta.containerId !== containerId || before.meta.parentToolCallId !== undefined) return null;
    if (before.item.id !== after.item.id || entityTypeOf(before.item) !== entityTypeOf(after.item)) return null;
    const { containers, children } = last.grouped;
    const group = containers.get(containerId)!.map((parsed) => (parsed === before ? after : parsed));
    const shown = this.cache.get(containerId)!.message;
    const message = convertContainer(containerId, group, children, this.normalizeMessages, createdAtFor);
    const messages = last.messages.map((candidate) => (candidate === shown ? message : candidate));
    const deps: AccumulatedItem[] = [];
    collectDeps(group, children, deps);
    containers.set(containerId, group);
    this.cache.set(containerId, { deps, message });
    this.last = { items, grouped: last.grouped, messages };
    return messages;
  }

  private parse(item: AccumulatedItem): ParsedItem {
    const existing = this.parsed.get(item);
    if (existing) return existing;
    const parsed: ParsedItem = { item, meta: parseItemMeta(item, MAINFRAME_META_NAMESPACE) };
    this.parsed.set(item, parsed);
    return parsed;
  }

  private group(items: readonly AccumulatedItem[]): Grouped {
    const children = new Map<string, ParsedItem[]>();
    const containers = new Map<string, ParsedItem[]>();
    const all = items.map((item) => this.parse(item));
    const owners = fallbackOwners(all);
    for (const parsed of all) {
      const parentId = parsed.meta.parentToolCallId;
      if (parentId !== undefined) {
        const list = children.get(parentId) ?? [];
        list.push(parsed);
        children.set(parentId, list);
        continue;
      }
      const containerId = parsed.meta.containerId ?? fallbackContainerId(parsed.item, owners);
      const list = containers.get(containerId) ?? [];
      list.push(parsed);
      containers.set(containerId, list);
    }
    return { containers, children };
  }
}

/** One-shot conversion with no cache — the stateless entry tests and the nested-transcript builders use. */
export function convertAcpItems(
  items: readonly AccumulatedItem[],
  createdAtFor: (key: EntityKey) => Date,
  normalizeMessages: NormalizeMessages,
): TranscriptMessageLike[] {
  return new TranscriptConverter(normalizeMessages).convert(items, createdAtFor);
}
