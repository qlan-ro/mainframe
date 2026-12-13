/**
 * Turn-grouped rows (todo #467): the turn an item belongs to, and the rows
 * the facade sends a client that opts into `turnRows`. Mirrors
 * `packages/core-rs/crates/mainframe-types/src/acp/extensions/turn.rs`.
 */
import { z } from 'zod';
import { KnownSessionUpdateListSchema } from './update.js';
import { ReplayBatchParamsSchema } from './extensions-notifications.js';

/** How a turn's run ended, as the daemon saw it (`TurnRowState.end`) or as its items say (`TurnFacts.end`). */
export const TurnEndSchema = z.enum(['finished', 'stopped', 'error']);
export type TurnEnd = z.infer<typeof TurnEndSchema>;

/**
 * What a whole turn says of itself, from its own items: the same however much of
 * it a client holds. Rides the turn's first item (`TurnItemMeta.facts`) and the row.
 */
export const TurnFactsSchema = z
  .object({
    /** Its provider turns' timings summed when each has one, else its messages' stream times. */
    durationMs: z.number().int().nonnegative().optional(),
    /** What the provider charged for it, summed over its messages. */
    costUsd: z.number().optional(),
    /** How its own items say its last provider turn ended; absent while a step has no outcome or nothing says. */
    end: TurnEndSchema.optional(),
  })
  .loose();
export type TurnFacts = z.infer<typeof TurnFactsSchema>;

/** How work that outlived its turn ended (`TurnCompletion.status`). */
export const CompletionStatusSchema = z.enum(['completed', 'failed', 'stopped']);
export type CompletionStatus = z.infer<typeof CompletionStatusSchema>;

/** What the work was: an agent's (a sub-agent, a delegated task, a workflow) or a background command's. */
export const CompletionKindSchema = z.enum(['agent', 'command']);
export type CompletionKind = z.infer<typeof CompletionKindSchema>;

/**
 * One piece of work a late result ended, by the call that started it. `kind` and `label` say what the work was as its
 * launch named it, so a turn the end woke names it before (or without) its launching call loading.
 */
export const TurnCompletionSchema = z
  .object({
    call: z.string(),
    status: CompletionStatusSchema,
    kind: CompletionKindSchema.optional().catch(undefined),
    label: z.string().optional().catch(undefined),
  })
  .loose();
export type TurnCompletion = z.infer<typeof TurnCompletionSchema>;

/**
 * `ItemMeta.turn`: where an item sits in its turn, and the facts the daemon reads
 * of it there, computed over the whole turn (the same live, replayed and from
 * history, whatever window a client holds).
 */
export const TurnItemMetaSchema = z
  .object({
    /**
     * `turn:` + the id of the turn's first container. A sub-agent's own item keeps
     * its turn's `id`; every other field (`part` too) is read over its card's own
     * items by the same rules (its first item per round carries `facts`).
     */
    id: z.string(),
    /** The part of the turn, from 0 at its prompt; a background reply or steered prompt opens the next. A delivered result and a hidden prompt's reply open a turn of their own. */
    part: z.number().int().nonnegative(),
    /** The role once the turn has ended: a part's last run of prose is its answer. */
    role: z.enum(['prompt', 'work', 'marker', 'answer']),
    /**
     * Only where the role differs while the turn runs (its row's `state.phase` is
     * running, or `needsYou`): a running part's answer is the prose after its last
     * step, so prose a later step left behind is `work` then.
     */
    liveRole: z.enum(['prompt', 'work', 'marker', 'answer']).optional(),
    /** On a failed step of the turn's own: whether a later step making the same call succeeded. */
    outcome: z.enum(['failed', 'retried']).optional(),
    /** On a call that starts work which can outlive it. */
    child: z.enum(['agent', 'task', 'workflow']).optional(),
    /** On the items of a container another element shows (a skill's text, a task's result): the calls that show it. */
    absorbedBy: z.array(z.string()).optional(),
    /** On the turn's first item only. */
    facts: TurnFactsSchema.optional(),
    /**
     * On a sub-agent's own item: which of the agent's rounds it belongs to, from 0
     * at its first. A round begins each time the agent is given input (a resumed
     * Claude agent's prompt, a Codex card's next provider turn), so a card reopened
     * inside one parent turn keeps its rounds apart while `id` still groups them
     * into that turn's row. The card's steps and the agent's own transcript
     * (`subagent_history_page`) number them alike.
     */
    round: z.number().int().nonnegative().optional(),
    /**
     * Work that outlived the turn which started it and has ended (a delegated task's delivered result, a background
     * agent's or command's notification, a Codex sub-agent's completion): on the items that carry the end, naming the
     * launching calls wherever they sit.
     */
    completes: z.array(TurnCompletionSchema).optional().catch(undefined),
  })
  .loose();
export type TurnItemMeta = z.infer<typeof TurnItemMetaSchema>;

/**
 * The `initialize` request `_meta["_mainframe.dev"]` key a client sets to
 * `true` to receive turn rows. Absent or `false` keeps the item stream exactly
 * as it was. The daemon answers such an `initialize` with
 * `MainframeCapabilities.turnRows: true`; it never advertises it otherwise.
 */
export const TURN_ROWS_OPT_IN_KEY = 'turnRows';

/** A row's state, stamped by the daemon as it sends the row. */
export const TurnRowStateSchema = z
  .object({
    phase: z.enum(['running', 'ended']),
    /** How the turn ended, when the daemon saw it end. */
    end: TurnEndSchema.optional(),
    /** A permission request, question or plan approval of this turn (or a sub-agent it started) waits for the user. */
    needsYou: z.boolean(),
  })
  .loose();
export type TurnRowState = z.infer<typeof TurnRowStateSchema>;

/**
 * One turn as the screen draws it. `items` are the item stream's own create
 * frames, in order; a sub-agent card carries its last 3 steps and is marked
 * `subagentEarlierSteps` when it held more.
 */
export const TurnRowSchema = z
  .object({
    turnId: z.string(),
    origin: z.enum(['prompt', 'leading']),
    items: KnownSessionUpdateListSchema,
    /** Only on a window's oldest row: how many of the turn's items come before the first one sent. `origin` stays the turn's own. */
    itemsBefore: z.number().int().nonnegative().optional(),
    /** Only on a history window's newest row: how many of the turn's items follow the last one sent. */
    itemsAfter: z.number().int().nonnegative().optional(),
    /** This row continues the row before it (the previous chunk's last): a row too large for one chunk is split between items. Append `items` to that row; `itemsBefore` rides only the first piece, `itemsAfter` only the last. */
    continued: z.boolean().optional(),
    state: TurnRowStateSchema,
    /** The whole turn's facts, as its first item carries them; also on a row whose first item was not sent. Absent on a `continued` piece. */
    facts: TurnFactsSchema.optional(),
  })
  .loose();
export type TurnRow = z.infer<typeof TurnRowSchema>;

/**
 * `_mainframe.dev/turn_rows`: a resume snapshot as rows, in bounded messages
 * (at most 256 items and about 1 MB of item JSON each). The first has
 * `replace: true` and starts the snapshot; each later one has
 * `replace: false` and appends its rows in order. A row that does not fit is
 * split between items: its later pieces have `continued: true` and append to
 * the row before them. The rows travel as `rows`, or (for a connection that
 * opted into compressed replay) as `batches`, each a zlib-deflated JSON array
 * of rows in base64, `count` rows each, in order. Stage the messages and
 * commit the snapshot together with its cursor on `replay_complete`; discard
 * a partial snapshot on disconnect.
 */
export const TurnRowsParamsSchema = z
  .object({
    sessionId: z.string(),
    replace: z.boolean(),
    rows: z.array(TurnRowSchema).optional(),
    batches: z.array(ReplayBatchParamsSchema).optional(),
  })
  .loose();
export type TurnRowsParams = z.infer<typeof TurnRowsParamsSchema>;

/** `_mainframe.dev/turn_update`: a row's new state, through the same FIFO as its items. */
export const TurnUpdateParamsSchema = z
  .object({
    sessionId: z.string(),
    turnId: z.string(),
    state: TurnRowStateSchema,
  })
  .loose();
export type TurnUpdateParams = z.infer<typeof TurnUpdateParamsSchema>;
