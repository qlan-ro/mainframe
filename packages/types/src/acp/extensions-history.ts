import { z } from 'zod';
import { KnownSessionUpdateListSchema } from './update.js';
import { ReplayBatchParamsSchema } from './extensions-notifications.js';
import { TurnRowSchema } from './extensions-turns.js';

/**
 * A history answer as turn rows, for a connection that opted into `turnRows`:
 * `rows` instead of `updates`, `rowBatches` instead of `batches`, and
 * `rowFrames: true` when `batchFrames` carry rows rather than updates.
 */
const RowFieldsSchema = {
  rows: z.array(TurnRowSchema).optional(),
  rowBatches: z.array(ReplayBatchParamsSchema).optional(),
  rowFrames: z.boolean().optional(),
};

export const WINDOWED_HISTORY_OPT_IN_KEY = 'windowedHistory';
export const HistoryWindowSchema = z
  .object({
    containers: z.number().int().optional(),
    items: z.number().int().optional(),
    /** Whole turns to send, newest first; replaces `containers` and `items` when set. */
    turns: z.number().int().optional(),
    floorItemId: z.string().optional(),
    contextItemIds: z.array(z.string()).optional(),
  })
  .loose();
export type HistoryWindow = z.infer<typeof HistoryWindowSchema>;

export const HistoryStateSchema = z
  .object({
    hasMore: z.boolean(),
    floorItemId: z.string().optional(),
    contextItemIds: z.array(z.string()).optional(),
  })
  .loose();
export type HistoryState = z.infer<typeof HistoryStateSchema>;

export const HistoryPageParamsSchema = z
  .object({
    sessionId: z.string(),
    before: z.string(),
    containers: z.number().int().optional(),
    items: z.number().int().optional(),
    /** Whole turns to page back; replaces `containers` and `items` when set. */
    turns: z.number().int().optional(),
    untilItemId: z.string().optional(),
  })
  .loose();
export type HistoryPageParams = z.infer<typeof HistoryPageParamsSchema>;

/**
 * Batches the RPC layer inflated from a response's binary frames, in order.
 * Client-side only: never on the wire, the transport fills it in (replacing
 * `batchFrames`) before the result reaches its consumer, which validates each
 * entry of `updates` like any other update.
 */
export const InflatedBatchSchema = z.object({ count: z.number().int().nonnegative(), updates: z.array(z.unknown()) });
export type InflatedBatch = z.infer<typeof InflatedBatchSchema>;

export const HistoryPageResultSchema = HistoryStateSchema.extend({
  updates: KnownSessionUpdateListSchema.optional(),
  batches: z.array(ReplayBatchParamsSchema).optional(),
  /** Binary frames carrying this result's batches (opt-in); the transport turns it into `inflatedBatches`. */
  batchFrames: z.number().int().nonnegative().optional(),
  inflatedBatches: z.array(InflatedBatchSchema).optional(),
  ...RowFieldsSchema,
  stale: z.boolean().optional(),
});
export type HistoryPageResult = z.infer<typeof HistoryPageResultSchema>;

/**
 * `_mainframe.dev/history_around`: a window of items centred on one item,
 * independent of the connection's history floor. `before` and `after` count
 * items (default 20, clamped to 0..200). `itemId` may be an item id, a
 * tool-use id or a container id.
 */
export const HistoryAroundParamsSchema = z
  .object({
    sessionId: z.string(),
    itemId: z.string(),
    before: z.number().int().optional(),
    after: z.number().int().optional(),
    /** Also return the target's descendants (a sub-agent's steps), up to a cap. */
    includeDescendants: z.boolean().optional(),
  })
  .loose();
export type HistoryAroundParams = z.infer<typeof HistoryAroundParamsSchema>;

/**
 * `_mainframe.dev/history_trim`: the client cut its loaded window back to the newest page; the
 * connection raises its history floor to `floorItemId`, so a `history_page` with `before` at the new
 * floor is accepted. The reply is a `HistoryPageResult` with no updates (the state, or `stale`).
 */
export const HistoryTrimParamsSchema = z.object({ sessionId: z.string(), floorItemId: z.string() }).loose();
export type HistoryTrimParams = z.infer<typeof HistoryTrimParamsSchema>;

export const HistoryAroundResultSchema = z
  .object({
    updates: KnownSessionUpdateListSchema.optional(),
    batches: z.array(ReplayBatchParamsSchema).optional(),
    batchFrames: z.number().int().nonnegative().optional(),
    inflatedBatches: z.array(InflatedBatchSchema).optional(),
    ...RowFieldsSchema,
    hasBefore: z.boolean(),
    hasAfter: z.boolean(),
    firstItemId: z.string().optional(),
    lastItemId: z.string().optional(),
    targetItemId: z.string().optional(),
    contextItemIds: z.array(z.string()).optional(),
    /** True when `includeDescendants` was asked and the cap cut the descendants short. */
    hasMoreDescendants: z.boolean().optional(),
    stale: z.boolean().optional(),
  })
  .loose();
export type HistoryAroundResult = z.infer<typeof HistoryAroundResultSchema>;

export const HistorySearchParamsSchema = z.object({ sessionId: z.string(), query: z.string() }).loose();
export type HistorySearchParams = z.infer<typeof HistorySearchParamsSchema>;
export const HistoryMatchSchema = z
  .object({
    containerId: z.string(),
    itemId: z.string(),
    occurrence: z.number().int().nonnegative(),
    /** Who wrote it. What another chat's agent sent here is `assistant`, although it stands in the user's place. */
    role: z.enum(['user', 'assistant']),
    /** When it was written; absent when its record has no time. */
    timestamp: z.string().optional(),
    /** The turn row holding the item, for a connection that opted into `turnRows`. */
    turnId: z.string().optional(),
    /** The words around the match, for a match outside the messages this connection has loaded. */
    snippet: z.string().optional(),
    /** Where in `snippet` this match starts: the words can hold several. */
    snippetAt: z.number().optional(),
  })
  .loose();
export type HistoryMatch = z.infer<typeof HistoryMatchSchema>;
export const HistorySearchResultSchema = z
  .object({
    total: z.number().int().nonnegative(),
    matches: z.array(HistoryMatchSchema),
    truncated: z.boolean().optional(),
  })
  .loose();
export type HistorySearchResult = z.infer<typeof HistorySearchResultSchema>;

export const SubagentHistoryParamsSchema = z
  .object({
    sessionId: z.string(),
    agentId: z.string(),
    /** Names a Claude workflow run: `agentId` is one of its agents, whose transcript sits in the run's own directory. */
    workflowRunId: z.string().optional(),
  })
  .loose();
export type SubagentHistoryParams = z.infer<typeof SubagentHistoryParamsSchema>;

export const SubagentHistoryPageParamsSchema = SubagentHistoryParamsSchema.extend({
  before: z.string().optional(),
  containers: z.number().int().optional(),
  untilItemId: z.string().optional(),
});
export type SubagentHistoryPageParams = z.infer<typeof SubagentHistoryPageParamsSchema>;

export const SubagentHistorySearchParamsSchema = SubagentHistoryParamsSchema.extend({
  query: z.string(),
});
export type SubagentHistorySearchParams = z.infer<typeof SubagentHistorySearchParamsSchema>;

export const SubagentHistoryExportResultSchema = z.object({ markdown: z.string() }).loose();
export type SubagentHistoryExportResult = z.infer<typeof SubagentHistoryExportResultSchema>;

export const SubagentRowFactsSchema = z
  .object({
    status: z.enum(['completed', 'failed', 'stopped', 'unknown']),
    source: z.enum(['result', 'notification', 'tail']).optional(),
    summary: z.string().nullish(),
    nativeAgentId: z.string().nullish(),
    hasResume: z.boolean().optional(),
    durationMs: z.number().nonnegative().nullish(),
    tokens: z.number().nonnegative().nullish(),
    toolUseCount: z.number().nonnegative().nullish(),
  })
  .loose();
export type SubagentRowFacts = z.infer<typeof SubagentRowFactsSchema>;
