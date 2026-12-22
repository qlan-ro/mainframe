/**
 * `session/update` with the 24 variants of the pinned v2 schema. `SessionUpdate` is the closed
 * union of known variants, so a switch on `sessionUpdate` narrows. A future or `_`-prefixed tag
 * is valid on the wire: it parses as an `UnknownSessionUpdate` that keeps the raw payload, and
 * readers route it apart from the known variants. A known tag with malformed required data rejects.
 */
import { z } from 'zod';
import { ContentChunkSchema } from './content.js';
import { MetaSchema } from './open-values.js';
import {
  IdleStateUpdateSchema,
  FutureStateSchema,
  RequiresActionStateSchema,
  RunningStateSchema,
  UnknownStateSchema,
} from './state.js';
import { ToolCallContentChunkSchema, ToolCallUpdateSchema } from './tool-call.js';
import {
  AvailableCommandsUpdateSchema,
  ConfigOptionUpdateSchema,
  NoticeSchema,
  PlanRemovedSchema,
  PlanUpdateSchema,
  SessionInfoUpdateSchema,
  TerminalOutputChunkSchema,
  TerminalUpdateSchema,
  UsageUpdateSchema,
} from './update-session.js';
import {
  CompactionSummaryChunkSchema,
  CompactionUpdateSchema,
  MessageUpsertSchema,
  ReplayCompleteSchema,
  SessionMessageChunkSchema,
  SessionMessageSchema,
  SubagentUpdateSchema,
} from './update-children.js';

function tagged<const Tag extends string>(tag: Tag) {
  return { sessionUpdate: z.literal(tag) };
}

const StateUpdateSchema = z.union([
  RunningStateSchema.extend(tagged('state_update')),
  IdleStateUpdateSchema.extend(tagged('state_update')),
  RequiresActionStateSchema.extend(tagged('state_update')),
  UnknownStateSchema.extend(tagged('state_update')),
  FutureStateSchema.extend(tagged('state_update')),
]);

const TaggedUpdateSchema = z.discriminatedUnion('sessionUpdate', [
  ContentChunkSchema.extend(tagged('user_message_chunk')),
  MessageUpsertSchema.extend(tagged('user_message')),
  ContentChunkSchema.extend(tagged('agent_message_chunk')),
  MessageUpsertSchema.extend(tagged('agent_message')),
  ContentChunkSchema.extend(tagged('agent_thought_chunk')),
  MessageUpsertSchema.extend(tagged('agent_thought')),
  ToolCallContentChunkSchema.extend(tagged('tool_call_content_chunk')),
  ToolCallUpdateSchema.extend(tagged('tool_call_update')),
  TerminalUpdateSchema.extend(tagged('terminal_update')),
  TerminalOutputChunkSchema.extend(tagged('terminal_output_chunk')),
  PlanUpdateSchema.extend(tagged('plan_update')),
  PlanRemovedSchema.extend(tagged('plan_removed')),
  AvailableCommandsUpdateSchema.extend(tagged('available_commands_update')),
  ConfigOptionUpdateSchema.extend(tagged('config_option_update')),
  SessionInfoUpdateSchema.extend(tagged('session_info_update')),
  UsageUpdateSchema.extend(tagged('usage_update')),
  NoticeSchema.extend(tagged('notice')),
  CompactionUpdateSchema.extend(tagged('compaction_update')),
  CompactionSummaryChunkSchema.extend(tagged('compaction_summary_chunk')),
  ReplayCompleteSchema.extend(tagged('replay_complete')),
  SubagentUpdateSchema.extend(tagged('subagent_update')),
  SessionMessageSchema.extend(tagged('session_message')),
  SessionMessageChunkSchema.extend(tagged('session_message_chunk')),
]);

// `state_update` nests a union with an open `state`, which cannot join the discriminated union.
export const SessionUpdateSchema = z.union([TaggedUpdateSchema, StateUpdateSchema]);
export type SessionUpdate = z.infer<typeof SessionUpdateSchema>;
export type SessionUpdateType = SessionUpdate['sessionUpdate'];
export type SessionUpdateOf<T extends SessionUpdateType> = Extract<SessionUpdate, { sessionUpdate: T }>;

export const SESSION_UPDATE_TYPES = [
  'user_message_chunk',
  'user_message',
  'agent_message_chunk',
  'agent_message',
  'agent_thought_chunk',
  'agent_thought',
  'state_update',
  'tool_call_content_chunk',
  'tool_call_update',
  'terminal_update',
  'terminal_output_chunk',
  'plan_update',
  'plan_removed',
  'available_commands_update',
  'config_option_update',
  'session_info_update',
  'usage_update',
  'notice',
  'compaction_update',
  'compaction_summary_chunk',
  'replay_complete',
  'subagent_update',
  'session_message',
  'session_message_chunk',
] as const satisfies readonly SessionUpdateType[];
type ListedTypes = (typeof SESSION_UPDATE_TYPES)[number];
const listsEveryType: [SessionUpdateType] extends [ListedTypes] ? true : never = true;
const KNOWN = new Set<string>(listsEveryType && SESSION_UPDATE_TYPES);

export const UnknownSessionUpdateSchema = z
  .object({ sessionUpdate: z.string().refine((tag) => !KNOWN.has(tag)), _meta: MetaSchema })
  .loose();
export type UnknownSessionUpdate = z.infer<typeof UnknownSessionUpdateSchema>;

export const AnySessionUpdateSchema = z.union([SessionUpdateSchema, UnknownSessionUpdateSchema]);
export type AnySessionUpdate = SessionUpdate | UnknownSessionUpdate;

export function isKnownSessionUpdate(update: AnySessionUpdate): update is SessionUpdate {
  return KNOWN.has(update.sessionUpdate);
}

/** A page or batch of updates: every known one must parse, and unknown ones are left out of the result. */
export const KnownSessionUpdateListSchema = z
  .array(AnySessionUpdateSchema)
  .transform((updates) => updates.filter(isKnownSessionUpdate));

export const UpdateSessionNotificationSchema = z
  .object({
    sessionId: z.string(),
    update: AnySessionUpdateSchema,
    _meta: MetaSchema,
  })
  .loose();
export type UpdateSessionNotification = z.infer<typeof UpdateSessionNotificationSchema>;
