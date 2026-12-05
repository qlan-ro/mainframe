/**
 * Shared view-model primitives for the items → `TranscriptMessageLike`
 * projection. One home for the content-part alias, the ≥1-part guard, and the
 * SINGLE `as`-cast site for synthetic/tool args (so the unsafe cast lives in
 * exactly one place instead of being sprinkled across the projection).
 */
import type { JsonObject, TranscriptPart } from './transcript-message';

export type ContentPart = TranscriptPart;

/** Guarantees ≥1 content part, so a message is never an empty array. */
export function ensureNonEmpty(parts: ContentPart[]): ContentPart[] {
  return parts.length > 0 ? parts : [{ type: 'text', text: '' }];
}

/**
 * The one place a typed args object is widened to a part's `JsonObject`. The
 * daemon payload is structurally JSON; the cast is confined here.
 */
export function toJsonArgs<T extends object>(args: T): JsonObject {
  return args as unknown as JsonObject;
}
