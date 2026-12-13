/**
 * Mainframe's `_mainframe.dev` extension namespace (todo #350) — the
 * handshake/control slice: the namespace key, agent capabilities advertised
 * in `initialize`, and the rich permission answer that reuses today's
 * `ControlResponse` semantics. Everything else in the namespace (out-of-band
 * notification params, in-band message/turn payloads) lives in
 * `extensions-notifications.ts` and `extensions-payload.ts` — split along
 * that seam because the file crossed 300 lines (see those files' headers for
 * the shared extensibility-discipline rationale, ACP-EVALUATION.md "What to
 * borrow" #6). Mirrors `mainframe-types/src/acp/extensions.rs`.
 */
import { z } from 'zod';
import type { ControlResponse } from '../adapter.js';
import { EXECUTION_MODES } from '../settings.js';

/** The `_meta` key every extension value below is namespaced under. */
export const MAINFRAME_META_NAMESPACE = '_mainframe.dev';

// `adapter.ts` has no Zod schema for `ControlResponse` to import — this
// mirrors it field-for-field (single-canonical-*type* rule; a validation
// schema is not the type) so the rich permission answer can be validated.
const ControlDestinationSchema = z.enum(['userSettings', 'projectSettings', 'localSettings', 'session', 'cliArg']);
const RuleBehaviorSchema = z.enum(['allow', 'deny', 'ask']);
const PermissionModeSchema = z.enum([...EXECUTION_MODES, 'plan']);
const ControlRuleSchema = z.object({ toolName: z.string(), ruleContent: z.string().optional() }).loose();
const ControlUpdateSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('addRules'),
      rules: z.array(ControlRuleSchema),
      behavior: RuleBehaviorSchema,
      destination: ControlDestinationSchema,
    })
    .loose(),
  z
    .object({
      type: z.literal('replaceRules'),
      rules: z.array(ControlRuleSchema),
      behavior: RuleBehaviorSchema,
      destination: ControlDestinationSchema,
    })
    .loose(),
  z
    .object({
      type: z.literal('removeRules'),
      rules: z.array(ControlRuleSchema),
      behavior: RuleBehaviorSchema,
      destination: ControlDestinationSchema,
    })
    .loose(),
  z.object({ type: z.literal('setMode'), mode: PermissionModeSchema, destination: ControlDestinationSchema }).loose(),
  z
    .object({
      type: z.literal('addDirectories'),
      directories: z.array(z.string()),
      destination: ControlDestinationSchema,
    })
    .loose(),
  z
    .object({
      type: z.literal('removeDirectories'),
      directories: z.array(z.string()),
      destination: ControlDestinationSchema,
    })
    .loose(),
]);
const ControlResponseSchema: z.ZodType<ControlResponse> = z
  .object({
    requestId: z.string(),
    toolUseId: z.string(),
    toolName: z.string().optional(),
    behavior: z.enum(['allow', 'deny']),
    updatedInput: z.record(z.string(), z.unknown()).optional(),
    updatedPermissions: z.array(ControlUpdateSchema).optional(),
    message: z.string().optional(),
    executionMode: z.enum(EXECUTION_MODES).optional(),
    clearContext: z.boolean().optional(),
  })
  .loose();

/**
 * Mainframe's agent-capabilities extension, advertised in `initialize`'s
 * response under `capabilities._meta["_mainframe.dev"]`.
 */
export const MainframeCapabilitiesSchema = z
  .object({
    richPermissionAnswers: z.boolean().optional(),
    queuedPrompts: z.boolean().optional(),
    retryMarkers: z.boolean().optional(),
    gateResolved: z.boolean().optional(),
    compactionProgress: z.boolean().optional(),
    resync: z.boolean().optional(),
    transcriptCleared: z.boolean().optional(),
    /** The `_mainframe.dev/heartbeat` cadence, sent only to a client that opted in with `HEARTBEAT_OPT_IN_KEY`. */
    heartbeatIntervalMs: z.number().int().nonnegative().optional(),
    /**
     * Whether `create_update` stamps `ITEM_CREATED_META_KEY` on an item's
     * complete first frame (spec Decision 37) — a client gates its strict
     * accumulator mode on this rather than assuming it.
     */
    itemCreationMarkers: z.boolean().optional(),
    /** When true, item streaming markers describe top-level text/thinking overlays; an absent/false marker means no overlay. */
    authoritativeItemStreaming: z.boolean().optional(),
    /**
     * Whether the daemon negotiates revision-versioned resume cursors
     * (todo #377): an opted-in connection's `session/resume` reply adds
     * `cursor` meta and is followed by `_mainframe.dev/cursor`
     * notifications after catch-up. A connection that does not opt in via
     * `REVISION_CURSORS_OPT_IN_KEY` keeps today's item-cursor-only wire
     * regardless of this flag.
     */
    revisionCursors: z.boolean().optional(),
    /**
     * Whether a full `session/resume` replay sends tool results older than
     * the newest containers as previews carrying the truncation marker, for
     * a connection that opted in with `REPLAY_RESULT_PREVIEWS_OPT_IN_KEY`
     * (spec Decision 41). The client expands a preview through the existing
     * full-result REST route.
     */
    replayResultPreviews: z.boolean().optional(),
    /**
     * Whether a `session/resume` replay can travel as
     * `_mainframe.dev/replay_batch` notifications (zlib-deflated JSON in
     * base64) for a connection that opted in with
     * `COMPRESSED_REPLAY_OPT_IN_KEY` (spec Decision 42).
     */
    compressedReplay: z.boolean().optional(),
    windowedHistory: z.boolean().optional(),
    historySearch: z.boolean().optional(),
    /** Whether `_mainframe.dev/history_around` is available. */
    historyAround: z.boolean().optional(),
    /** Whether `history_around` honours `includeDescendants`. */
    historyAroundDescendants: z.boolean().optional(),
    /** Whether `_mainframe.dev/history_trim` is available. */
    historyTrim: z.boolean().optional(),
    lazyToolImages: z.boolean().optional(),
    /**
     * Whether history responses (`history_page`, `history_around`,
     * `subagent_history_page`) can carry their compressed batches as binary
     * WebSocket frames for a connection that opted in with
     * `BINARY_HISTORY_FRAMES_OPT_IN_KEY`.
     */
    binaryHistoryFrames: z.boolean().optional(),
    /** Present (`true`) only in the reply to an `initialize` that opted in with `TURN_ROWS_OPT_IN_KEY`. */
    turnRows: z.boolean().optional(),
  })
  .loose();
export type MainframeCapabilities = z.infer<typeof MainframeCapabilitiesSchema>;

/**
 * The `initialize` request `capabilities._meta["_mainframe.dev"]` key a client sets to
 * `true` to opt into revision-versioned resume cursors (todo #377). Absent
 * or `false` keeps the connection on item cursors only, byte-identical to
 * today, even when `MainframeCapabilities.revisionCursors` advertises
 * server support.
 */
export const REVISION_CURSORS_OPT_IN_KEY = 'revisionCursors';

/**
 * The `initialize` request `capabilities._meta["_mainframe.dev"]` key a client sets to
 * `true` to receive replay result previews (spec Decision 41). Absent or
 * `false` keeps every replayed tool result full, even when
 * `MainframeCapabilities.replayResultPreviews` advertises server support.
 */
export const REPLAY_RESULT_PREVIEWS_OPT_IN_KEY = 'replayResultPreviews';

/**
 * The `initialize` request `capabilities._meta["_mainframe.dev"]` key a client sets to
 * `true` to receive resume replays as compressed batches (spec Decision 42).
 * Absent or `false` keeps the per-update replay, even when
 * `MainframeCapabilities.compressedReplay` advertises server support.
 */
export const COMPRESSED_REPLAY_OPT_IN_KEY = 'compressedReplay';

/**
 * The `initialize` request `capabilities._meta["_mainframe.dev"]` key a client sets to
 * `true` to receive history responses with their compressed batches as binary
 * frames instead of base64 inside the JSON. Absent or `false` keeps the
 * `batches` (or `updates`) form exactly as it was.
 */
export const BINARY_HISTORY_FRAMES_OPT_IN_KEY = 'binaryHistoryFrames';

/**
 * The `initialize` request `capabilities._meta["_mainframe.dev"]` key a client
 * sets to `true` to receive `_mainframe.dev/heartbeat` every
 * `heartbeatIntervalMs`. Without it the daemon sends none, so a client must
 * not arm a heartbeat watchdog.
 */
export const HEARTBEAT_OPT_IN_KEY = 'heartbeat';

/** The `initialize` request `capabilities._meta["_mainframe.dev"]` key a client sets to `true` to receive tool images by reference. */
export const LAZY_TOOL_IMAGES_OPT_IN_KEY = 'lazyToolImages';

/**
 * The replay boundary a revision-cursor `session/resume` reply returns and
 * the `_mainframe.dev/cursor` notification advances (todo #377). `epoch`
 * identifies the log generation — `transcript_cleared`, `resync`,
 * compaction, and a tool-call vanish each rotate it, which invalidates
 * every cursor from the prior epoch. `revision` is the daemon's monotonic
 * per-chat counter. Mirrors
 * `mainframe-types/src/acp/extensions.rs`'s `RevisionCursor`.
 */
export const RevisionCursorSchema = z
  .object({
    epoch: z.string(),
    revision: z.number().int().nonnegative(),
  })
  .loose();
export type RevisionCursor = z.infer<typeof RevisionCursorSchema>;

/** `replayFrom.type` resuming after one stable item: a Mainframe cursor, so `_`-prefixed as ACP requires. */
export const ITEM_REPLAY_CURSOR = '_mainframe.dev/item';
/** `replayFrom.type` resuming from a server-issued `{epoch, revision}`; only for a connection that opted into revision cursors. */
export const REVISION_REPLAY_CURSOR = '_mainframe.dev/revision';

/**
 * `ResumeSessionRequest.replayFrom`'s wire shape. `start` is ACP's full
 * replay; the two Mainframe cursors resume after an item or a revision and
 * fall back to a full replay (`fullReplay` in the reply meta) when the daemon
 * cannot honour them. An absent `replayFrom` resumes state only.
 */
export const ReplayCursorSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('start') }),
  z.object({ type: z.literal(ITEM_REPLAY_CURSOR), itemId: z.string() }),
  z.object({
    type: z.literal(REVISION_REPLAY_CURSOR),
    epoch: z.string(),
    revision: z.number().int().nonnegative(),
  }),
]);
export type ReplayCursor = z.infer<typeof ReplayCursorSchema>;

/**
 * The rich permission answer (spec decision 12): today's `ControlResponse`
 * semantics, reused verbatim per the single-canonical-type rule rather than
 * redefined for the facade.
 */
export const RichPermissionAnswerSchema: z.ZodType<{ controlResponse: ControlResponse }> = z
  .object({
    controlResponse: ControlResponseSchema,
  })
  .loose();
export type RichPermissionAnswer = z.infer<typeof RichPermissionAnswerSchema>;
