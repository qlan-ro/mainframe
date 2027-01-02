/**
 * Provider segments of a chat: one chat, many provider-native sessions.
 * Mirrors `mainframe-types/src/segment.rs`. Each type is the inferred shape
 * of its schema, so the wire contract is defined once.
 */
import { z } from 'zod';

export const SegmentKindSchema = z.enum(['initial', 'provider_switch', 'context_reset']);
export type SegmentKind = z.infer<typeof SegmentKindSchema>;

export const HandoffStrategySchema = z.enum(['delta', 'full']);
export type HandoffStrategy = z.infer<typeof HandoffStrategySchema>;

export const HandoffStatusSchema = z.enum(['pending', 'delivered', 'superseded']);
export type HandoffStatus = z.infer<typeof HandoffStatusSchema>;

export const HandoffSummarySchema = z.object({
  id: z.string(),
  strategy: HandoffStrategySchema,
  status: HandoffStatusSchema,
  itemCount: z.number(),
  omittedCount: z.number(),
  fellBackToFresh: z.boolean(),
});
export type HandoffSummary = z.infer<typeof HandoffSummarySchema>;

/** The totals of the segment a switch closed, shown in the divider's hint. */
export const SegmentTotalsSchema = z.object({
  adapterId: z.string(),
  model: z.string().nullable(),
  turnCount: z.number(),
  totalCost: z.number(),
  totalTokensInput: z.number(),
  totalTokensOutput: z.number(),
});
export type SegmentTotals = z.infer<typeof SegmentTotalsSchema>;

/** Where a moved chat came from and what it brought. Mirrors `MovedFrom` in Rust. */
export const MovedFromSchema = z.object({
  /** The link of the owner's own worker it left. Each client knows its name. */
  worker: z.string().optional(),
  /** The member who handed it over. */
  person: z.string().optional(),
  commits: z.number(),
  /** The first few of `fileCount` files with uncommitted changes. */
  files: z.array(z.string()),
  fileCount: z.number(),
  /** The branch it got here, where that isn't the name it had. */
  branch: z.string().optional(),
  /** New files that stayed on the worker it left, by choice. */
  leftOut: z.array(z.string()).optional(),
});
export type MovedFrom = z.infer<typeof MovedFromSchema>;

/** The tool every step copied from another worker or person is shown as; `input.tool` is what ran there. */
export const IMPORTED_STEP_TOOL = 'imported_step';

/** The divider a segment after the chat's first opens with. */
export const ProviderSwitchMarkerSchema = z.object({
  segmentId: z.string(),
  kind: SegmentKindSchema,
  fromAdapterId: z.string(),
  toAdapterId: z.string(),
  fromAdapterName: z.string(),
  toAdapterName: z.string(),
  toModel: z.string().nullable(),
  /** True when the segment returns to a native session the chat used before. */
  resumed: z.boolean(),
  previous: SegmentTotalsSchema,
  handoff: HandoffSummarySchema.nullable(),
  /** The chat was moved here, so the divider says from where instead. */
  moved: MovedFromSchema.optional(),
});
export type ProviderSwitchMarker = z.infer<typeof ProviderSwitchMarkerSchema>;

/** `GET /api/chats/:id/segments` row. */
export const ChatSegmentSchema = z.object({
  id: z.string(),
  ordinal: z.number(),
  kind: SegmentKindSchema,
  adapterId: z.string(),
  model: z.string().nullable(),
  borrowed: z.boolean(),
  nativeSessionId: z.string().nullable(),
  turnCount: z.number(),
  totalCost: z.number(),
  totalTokensInput: z.number(),
  totalTokensOutput: z.number(),
  createdAt: z.string(),
  closedAt: z.string().nullable(),
  handoff: HandoffSummarySchema.nullable(),
});
export type ChatSegment = z.infer<typeof ChatSegmentSchema>;

const EffortLevelSchema = z.enum(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']);

/** `POST /api/chats/:id/switch-provider` body. Unknown fields are refused. */
export const SwitchProviderBodySchema = z
  .object({
    adapterId: z.string().regex(/^[a-zA-Z0-9_-]+$/),
    model: z.string().min(1).optional(),
    tuning: z
      .object({
        effort: EffortLevelSchema.nullable().optional(),
        fast: z.boolean().nullable().optional(),
        ultracode: z.boolean().nullable().optional(),
        adaptiveThinking: z.boolean().nullable().optional(),
      })
      .strict()
      .optional(),
    /** The person agreed to lose what the current provider has scheduled. */
    endScheduled: z.boolean().optional(),
  })
  .strict();
/** The refusal's `code` while the current provider has work scheduled that the switch would end. */
export const SCHEDULED_WORK = 'scheduled_work';
export type SwitchProviderBody = z.infer<typeof SwitchProviderBodySchema>;

function itemsLeftOut(omitted: number): string {
  return omitted === 0 ? '' : `, with ${omitted} ${omitted === 1 ? 'item' : 'items'} left out`;
}

/** `worker`: the name of the worker it left, where the client knows it. */
export const movedLabel = ({ person }: MovedFrom, worker = 'another worker') =>
  person ? `Handed off by ${person}` : `Moved from ${worker}`;

/**
 * The divider's one-line label. Mirrors `ProviderSwitchMarker::label` in
 * Rust, which renders the same text as the fallback for older clients.
 */
export function providerSwitchLabel(marker: ProviderSwitchMarker): string {
  if (marker.moved) return movedLabel(marker.moved);
  const to = marker.toAdapterName;
  if (marker.kind === 'context_reset') return `New ${to} session · earlier context cleared`;
  const handoff = marker.handoff;
  if (!handoff) {
    return marker.resumed
      ? `Back to ${to} · resumes its earlier session with your next message`
      : `Switched to ${to} · context hands off with your next message`;
  }
  const leftOut = itemsLeftOut(handoff.omittedCount);
  if (handoff.fellBackToFresh) return `Back to ${to} · new session · it has everything so far${leftOut}`;
  if (marker.resumed) return `Back to ${to} · resumed earlier session · caught up${leftOut}`;
  return `Switched to ${to} · it has everything so far${leftOut}`;
}
