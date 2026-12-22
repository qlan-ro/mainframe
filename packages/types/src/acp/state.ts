/**
 * `state_update`: a snapshot of the session's foreground activity, replaced whole by the next one.
 * `unknown` means the agent lost observability; a future state means generic busy until a known
 * state arrives. `idle` ends foreground work whatever its stop reason, including none or a future one.
 */
import { z } from 'zod';
import { MAINFRAME_META_NAMESPACE } from './extensions.js';
import { AcpErrorSchema, lenient, MetaSchema, openString, type OpenString } from './open-values.js';

export const BackgroundWorkSchema = z.union([
  z.object({ type: z.literal('terminal'), terminalId: z.string(), _meta: MetaSchema }).loose(),
  z.object({ type: z.literal('tool_call'), toolCallId: z.string(), _meta: MetaSchema }).loose(),
  z.object({ type: z.literal('subagent'), sessionId: z.string(), _meta: MetaSchema }).loose(),
  // A future item still means background work is running, so it is kept rather than skipped.
  z.object({ type: z.string().refine((type) => !['terminal', 'tool_call', 'subagent'].includes(type)) }).loose(),
]);
export type BackgroundWork = z.infer<typeof BackgroundWorkSchema>;

/** Omitted or `null` means the agent is not reporting background work; `[]` means none runs. */
const background = lenient(z.array(BackgroundWorkSchema));

export const STOP_REASONS = ['end_turn', 'max_tokens', 'max_turn_requests', 'refusal', 'cancelled', 'error'] as const;
export const StopReasonSchema = openString(STOP_REASONS);
export type StopReason = OpenString<(typeof STOP_REASONS)[number]>;

/**
 * The daemon-recorded start of the current turn on a `running` update's `_meta["_mainframe.dev"]`,
 * in epoch milliseconds. A malformed value is dropped rather than failing the update.
 */
export const TurnStartMetaSchema = z
  .object({
    startedAtMs: z.number().int().nonnegative().optional().catch(undefined),
  })
  .loose();
export type TurnStartMeta = z.infer<typeof TurnStartMetaSchema>;

const RunningMetaSchema = z
  .object({ [MAINFRAME_META_NAMESPACE]: TurnStartMetaSchema.optional().catch(undefined) })
  .loose()
  .nullish()
  .catch(undefined);

export const RunningStateSchema = z
  .object({ state: z.literal('running'), background, _meta: RunningMetaSchema })
  .loose();
export const IdleStateUpdateSchema = z
  .object({
    state: z.literal('idle'),
    stopReason: lenient(StopReasonSchema),
    error: lenient(AcpErrorSchema),
    background,
    _meta: MetaSchema,
  })
  .loose();
export type IdleStateUpdate = z.infer<typeof IdleStateUpdateSchema>;
/** The turn waits on the user; it keeps the start a `running` update carries, so one elapsed timer spans both. */
export const RequiresActionStateSchema = z
  .object({ state: z.literal('requires_action'), background, _meta: RunningMetaSchema })
  .loose();
export const UnknownStateSchema = z.object({ state: z.literal('unknown'), background, _meta: MetaSchema }).loose();

export const KNOWN_SESSION_STATES = ['running', 'idle', 'requires_action', 'unknown'] as const;
export const FutureStateSchema = z
  .object({
    state: z.string().refine((state) => !(KNOWN_SESSION_STATES as readonly string[]).includes(state)),
    background,
    _meta: MetaSchema,
  })
  .loose();

export const SessionStateSchema = z.union([
  RunningStateSchema,
  IdleStateUpdateSchema,
  RequiresActionStateSchema,
  UnknownStateSchema,
  FutureStateSchema,
]);
export type SessionState = z.infer<typeof SessionStateSchema>;
export type RunningState = z.infer<typeof RunningStateSchema>;
export type RequiresActionState = z.infer<typeof RequiresActionStateSchema>;
export type KnownSessionState = Extract<SessionState, { state: (typeof KNOWN_SESSION_STATES)[number] }>;

export function isKnownSessionState<S extends SessionState>(update: S): update is Extract<S, KnownSessionState> {
  return (KNOWN_SESSION_STATES as readonly string[]).includes(update.state);
}

/** A turn in progress: running, or waiting on the user before it goes on. */
export function isActiveTurnState<S extends SessionState>(
  update: S,
): update is Extract<S, RunningState | RequiresActionState> {
  return update.state === 'running' || update.state === 'requires_action';
}

export function isIdleState<S extends SessionState>(update: S): update is Extract<S, IdleStateUpdate> {
  return update.state === 'idle';
}
