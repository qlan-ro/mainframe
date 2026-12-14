import { PresentationSourcesSchema } from '../transcript-presentation.js';
/**
 * Mainframe's `_mainframe.dev` extension namespace (todo #350) — payloads
 * that ride an in-band message/turn `_meta["_mainframe.dev"]` (as opposed to
 * standalone out-of-band notification params, which live in
 * `extensions-notifications.ts`). Split out of `extensions.ts` once that
 * file crossed 300 lines; see its header for the shared
 * extensibility-discipline rationale. Mirrors
 * `mainframe-types/src/acp/extensions.rs`.
 */
import { z } from 'zod';
import { ToolCallTimingSchema } from '../tool-call-timing.js';
import { CommandExecutionMetadataSchema } from '../command-execution.js';
import { ProviderSwitchMarkerSchema } from '../segment.js';
import { TurnItemMetaSchema } from './extensions-turns.js';

/**
 * The CLI's own context-occupancy percentage riding a `usage_update`'s
 * `_meta["_mainframe.dev"]` — not derivable from used/size (the CLI accounts
 * for its usable-window buffer).
 */
export const UsageMetaSchema = z
  .object({
    percentage: z.number(),
  })
  .loose();
export type UsageMeta = z.infer<typeof UsageMetaSchema>;

/** A plan entry's `_meta["_mainframe.dev"]`: the wording a step takes while it runs, when that differs. */
export const PlanEntryMetaSchema = z
  .object({
    activeForm: z.string(),
  })
  .loose();
export type PlanEntryMeta = z.infer<typeof PlanEntryMetaSchema>;

/**
 * `api_retry` modeled as a content-replacing patch plus this marker (spec
 * decision 10), riding a message/tool-call upsert's `_meta["_mainframe.dev"]`
 * alongside the replaced content — never a distinct lifecycle frame.
 */
export const RetryMarkerSchema = z
  .object({
    attempt: z.number().int(),
    reason: z.string().optional(),
  })
  .loose();
export type RetryMarker = z.infer<typeof RetryMarkerSchema>;

// `chat.ts` has no Zod schema for `DiffHunk` to import — same mirror
// rationale as `ControlResponseSchema` in `extensions.ts`.
const DiffHunkSchema = z
  .object({
    oldStart: z.number().int(),
    oldLines: z.number().int(),
    newStart: z.number().int(),
    newLines: z.number().int(),
    lines: z.array(z.string()),
  })
  .loose();

/**
 * The fidelity payload a `diff` tool-call content entry carries in its own
 * `_meta["_mainframe.dev"]` (spec Decision 15): the legacy display
 * pipeline's structured hunks plus the full before/after file text —
 * neither survives a round trip through git-patch text, and the desktop
 * Edit/Write cards consume exactly this shape (`mapToolResult`). Generic
 * ACP clients ignore it and render the sibling `patch` text.
 */
export const StructuredDiffSchema = z
  .object({
    structuredPatch: z.array(DiffHunkSchema),
    originalFile: z.string().optional(),
    modifiedFile: z.string().optional(),
  })
  .loose();
export type StructuredDiff = z.infer<typeof StructuredDiffSchema>;

/**
 * The `_meta["_mainframe.dev"]` key `create_update` stamps on an item's
 * complete first frame, live or replayed (spec Decision 37) — nothing else
 * carries it, so its presence exactly means "this frame is the item's
 * complete first state".
 */
export const ITEM_CREATED_META_KEY = 'created';

/**
 * The `_meta["_mainframe.dev"]` key naming the task behind an item,
 * `{ taskId, kind }`: on the tool call Mainframe starts for a task no
 * terminal or child session shows, and on a child's `subagent_update` while
 * the child offers `cancel`.
 */
export const BACKGROUND_TASK_META_KEY = 'backgroundTask';

/** `ItemMetaSchema.skillLoaded` — mirrors `LeafContent.SkillLoaded`. */
export const SkillLoadedMetaSchema = z
  .object({
    skillName: z.string(),
    path: z.string(),
    content: z.string(),
  })
  .loose();
export type SkillLoadedMeta = z.infer<typeof SkillLoadedMetaSchema>;

/**
 * Display-fidelity payload riding every encoded item's
 * `_meta["_mainframe.dev"]` (desktop-cutover pass): the legacy
 * `DisplayMessage` context the core ACP item grammar has no field for.
 * `containerId` is the reaggregation key — the client folds items back into
 * per-container messages; `messageMeta` is the raw `DisplayMessage.metadata`
 * map passed through verbatim (attachments, command, cost_usd, …).
 */
export const ItemMetaSchema = z
  .object({
    toolCallTiming: ToolCallTimingSchema.optional().catch(undefined),
    timestamp: z.string().optional(),
    containerId: z.string().optional(),
    commandExecution: CommandExecutionMetadataSchema.optional(),
    parentToolCallId: z.string().optional(),
    sourceToolCallId: z.string().optional(),
    kind: z.enum(['system', 'error']).optional(),
    errorText: z.string().optional(),
    skillLoaded: SkillLoadedMetaSchema.optional(),
    isCompacted: z.boolean().optional(),
    compaction: z
      .object({
        origin: z.literal('idle'),
        requestId: z.string(),
        sessionGeneration: z.string(),
        commandUuid: z.string().optional(),
        vendorId: z.string().optional(),
        beforeTokens: z.number().int().nonnegative().optional(),
        afterTokens: z.number().int().nonnegative().optional(),
      })
      .optional(),
    actionable: z.boolean().optional(),
    /** The divider a provider switch (or context reset) opens a segment with. */
    providerSwitch: ProviderSwitchMarkerSchema.optional().catch(undefined),
    messageMeta: z.record(z.string(), z.unknown()).optional(),
    groupId: z.string().optional(),
    subagent: z.boolean().optional(),
    /**
     * True only on the item the partial-message overlay currently backs
     * (spec Decision 39). Drops through the same diff as the committing
     * text, or the item is cleared on abort; clients drive per-part
     * streaming status from this, never from position.
     */
    streaming: z.boolean().optional(),
    presentationSources: PresentationSourcesSchema.optional().catch(undefined),
    /** On a failed tool call: it never ran, because the user or a permission rule refused it (#563). */
    toolDenied: z.boolean().optional(),
    /** Set on a sub-agent card whose earlier steps a turn row left out (#467). */
    subagentEarlierSteps: z.boolean().optional(),
    /** Where the item sits in its turn (#467). */
    turn: TurnItemMetaSchema.optional().catch(undefined),
  })
  .loose();
export type ItemMeta = z.infer<typeof ItemMetaSchema>;

/**
 * The marker a truncated tool-result text block carries in its own
 * `_meta["_mainframe.dev"]` (spec decision 20): the legacy pipeline's
 * `truncated`/`fullBytes` pair, which clients use to offer the on-demand
 * full-output fetch — the same affordance the legacy dialect's
 * `ToolCallResult` carries inline.
 */
export const TruncationMarkerSchema = z
  .object({
    truncated: z.boolean(),
    fullBytes: z.number().int().nonnegative(),
  })
  .loose();
export type TruncationMarker = z.infer<typeof TruncationMarkerSchema>;
