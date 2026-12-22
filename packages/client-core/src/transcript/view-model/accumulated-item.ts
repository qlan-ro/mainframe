/**
 * Entity shapes, options and the `apply()` outcome for `AcpItemAccumulator`. Entities are
 * immutable: a frame replaces the object it touches, so converters can cache by identity.
 */
import {
  BACKGROUND_TASK_META_KEY,
  ITEM_CREATED_META_KEY,
  MAINFRAME_META_NAMESPACE,
  type CompactionStatus,
  type ContentBlock,
  type ToolCallCapabilities,
  type ToolCallContent,
  type ToolCallLocation,
  type ToolCallStatus,
  type ToolKind,
} from '@qlan-ro/mainframe-types';

export type AccumulatedItemRole = 'user' | 'agent';

/** Where an item's creation frame landed: the live stream, or a resume/full replay (D4 staging). Unset in legacy mode. */
export type AccumulatorItemOrigin = 'live' | 'replay';

interface EntityBase {
  id: string;
  meta?: Record<string, unknown>;
  origin?: AccumulatorItemOrigin;
  /** Set only when the frame was applied for a session other than the accumulator's own. */
  sessionId?: string;
}

export interface AccumulatedMessageItem extends EntityBase {
  kind: 'message';
  role: AccumulatedItemRole;
  content: ContentBlock[];
}

export interface AccumulatedThoughtItem extends EntityBase {
  kind: 'thought';
  content: ContentBlock[];
}

export interface AccumulatedToolCallItem extends EntityBase {
  kind: 'tool-call';
  name?: string;
  title?: string;
  toolKind?: ToolKind;
  status?: ToolCallStatus;
  content: ToolCallContent[];
  locations?: ToolCallLocation[];
  rawInput?: unknown;
  rawOutput?: unknown;
  capabilities?: ToolCallCapabilities;
}

/** What the transcript renders today. */
export type AccumulatedItem = AccumulatedMessageItem | AccumulatedThoughtItem | AccumulatedToolCallItem;

export interface AccumulatedSessionMessageItem extends EntityBase {
  kind: 'session-message';
  senderSessionId?: string;
  recipientSessionId?: string;
  senderMessageId?: string;
  recipientMessageId?: string;
  content: ContentBlock[];
}

export interface AccumulatedCompactionItem extends EntityBase {
  kind: 'compaction';
  status: CompactionStatus;
  summary: ContentBlock[];
  error?: string;
}

/** Every transcript entity, including the kinds no view renders yet. */
export type AccumulatedEntity = AccumulatedItem | AccumulatedSessionMessageItem | AccumulatedCompactionItem;

export function isRenderedItem(entity: AccumulatedEntity): entity is AccumulatedItem {
  if (entity.kind === 'tool-call') return !standsForBackgroundTask(entity);
  return entity.kind === 'message' || entity.kind === 'thought';
}

/** The call the daemon starts for a background task, which the activity bar already shows. */
function standsForBackgroundTask(item: AccumulatedToolCallItem): boolean {
  const mainframe = item.meta?.[MAINFRAME_META_NAMESPACE];
  return typeof mainframe === 'object' && mainframe !== null && BACKGROUND_TASK_META_KEY in mainframe;
}

const markers = new WeakMap<AccumulatedCompactionItem, AccumulatedMessageItem>();

/** A completed compaction shows as the transcript's compaction marker; any other status shows nothing. */
export function renderedItem(entity: AccumulatedEntity): AccumulatedItem | undefined {
  if (isRenderedItem(entity)) return entity;
  if (entity.kind !== 'compaction' || entity.status !== 'completed') return undefined;
  let marker = markers.get(entity);
  if (!marker) {
    marker = compactionMarker(entity);
    markers.set(entity, marker);
  }
  return marker;
}

function compactionMarker(entity: AccumulatedCompactionItem): AccumulatedMessageItem {
  const namespace = entity.meta?.[MAINFRAME_META_NAMESPACE];
  const own = typeof namespace === 'object' && namespace !== null ? namespace : {};
  const meta = { ...entity.meta, [MAINFRAME_META_NAMESPACE]: { ...own, isCompacted: true } };
  const marker: AccumulatedMessageItem = { kind: 'message', role: 'agent', id: entity.id, content: [], meta };
  if (entity.origin) marker.origin = entity.origin;
  if (entity.sessionId !== undefined) marker.sessionId = entity.sessionId;
  return marker;
}

export interface AcpItemAccumulatorOptions {
  /** True once the daemon advertises `itemCreationMarkers` (`MainframeCapabilities`). */
  strictCreation?: boolean;
}

/**
 * `apply()`'s result. `needs-replay`: the frame named an unknown entity without a creation
 * marker and was not applied, so the session plane resyncs. `ignored`: a no-op by wire grammar
 * or a transient update. `created` is true only when this call made a brand-new entity.
 */
export interface ApplyOutcome {
  kind: 'applied' | 'ignored' | 'needs-replay';
  created: boolean;
}

export const APPLIED: ApplyOutcome = { kind: 'applied', created: false };
export const APPLIED_CREATED: ApplyOutcome = { kind: 'applied', created: true };
export const IGNORED: ApplyOutcome = { kind: 'ignored', created: false };
export const NEEDS_REPLAY: ApplyOutcome = { kind: 'needs-replay', created: false };

/** True only for the frame shape `create_update` (daemon `session_state/updates.rs`) stamps. */
export function isCreationFrame(meta: Record<string, unknown> | null | undefined): boolean {
  const ns = meta?.[MAINFRAME_META_NAMESPACE];
  if (typeof ns !== 'object' || ns === null) return false;
  return (ns as Record<string, unknown>)[ITEM_CREATED_META_KEY] === true;
}

/** Append a chunk's block, coalescing text into a trailing text block. */
export function appendBlock(blocks: ContentBlock[], incoming: ContentBlock): ContentBlock[] {
  const tail = blocks[blocks.length - 1];
  if (incoming.type === 'text' && tail?.type === 'text') {
    return [...blocks.slice(0, -1), { ...tail, text: tail.text + incoming.text }];
  }
  return [...blocks, incoming];
}
