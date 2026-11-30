/**
 * Turn-grouped rows (todo #467): the turn an item belongs to, and the rows
 * the facade sends a client that opts into `turnRows`. Mirrors
 * `packages/core-rs/crates/mainframe-types/src/acp/extensions/turn.rs`.
 */
import { z } from 'zod';
import { SessionUpdateSchema } from './update.js';
import { ReplayBatchParamsSchema } from './extensions-notifications.js';

/** `ItemMeta.turn`: where an item sits in its turn. */
export const TurnItemMetaSchema = z
  .object({
    /** `turn:` + the id of the turn's first container. */
    id: z.string(),
    /** The part of the turn, from 0 at its prompt; a background reply or steered prompt opens the next. */
    part: z.number().int().nonnegative(),
    role: z.enum(['prompt', 'work', 'marker', 'answer']),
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
    end: z.enum(['finished', 'stopped', 'error']).optional(),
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
    items: z.array(SessionUpdateSchema),
    /** Only on a window's oldest row: how many of the turn's items come before the first one sent. `origin` stays the turn's own. */
    itemsBefore: z.number().int().nonnegative().optional(),
    /** Only on a history window's newest row: how many of the turn's items follow the last one sent. */
    itemsAfter: z.number().int().nonnegative().optional(),
    state: TurnRowStateSchema,
  })
  .loose();
export type TurnRow = z.infer<typeof TurnRowSchema>;

/**
 * `_mainframe.dev/turn_rows`: a resume snapshot as rows, in bounded messages
 * of whole rows. The first has `replace: true` and swaps the client's rows;
 * each later one has `replace: false` and appends its rows in order. The rows
 * travel as `rows`, or (for a connection that opted into compressed replay)
 * as `batches`, each a zlib-deflated JSON array of rows in base64, `count`
 * rows each, in order.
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
