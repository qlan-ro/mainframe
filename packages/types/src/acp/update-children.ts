/**
 * Compaction, replay completion, child sessions and inter-session messages. A compaction and a
 * session message are transcript entities keyed by their own ID; a subagent update registers
 * the child on its immediate parent and patches its display metadata.
 */
import { z } from 'zod';
import { ContentBlockOrUnrecognisedSchema, ContentListSchema } from './content.js';
import { lenient, MetaSchema, openString, type OpenString } from './open-values.js';
import { SessionStateSchema } from './state.js';

export const COMPACTION_STATUSES = ['in_progress', 'completed', 'failed', 'cancelled'] as const;
export type CompactionStatus = OpenString<(typeof COMPACTION_STATUSES)[number]>;

/** `status: null` resets to `in_progress`; `summary` replaces whole. */
export const CompactionUpdateSchema = z
  .object({
    compactionId: z.string(),
    status: lenient(openString(COMPACTION_STATUSES)),
    summary: ContentListSchema,
    error: lenient(z.string()),
    _meta: MetaSchema,
  })
  .loose();
export type CompactionUpdate = z.infer<typeof CompactionUpdateSchema>;

export const CompactionSummaryChunkSchema = z
  .object({ compactionId: z.string(), content: ContentBlockOrUnrecognisedSchema, _meta: MetaSchema })
  .loose();
export type CompactionSummaryChunk = z.infer<typeof CompactionSummaryChunkSchema>;

/** Ends the history replay a `session/resume` with `replayFrom` requested. */
export const ReplayCompleteSchema = z.object({ _meta: MetaSchema }).loose();

/** `state: null` leaves the child's activity unconfirmed, which is neither idle nor cancelled. */
export const SubagentUpdateSchema = z
  .object({
    sessionId: z.string(),
    title: lenient(z.string()),
    description: lenient(z.string()),
    capabilities: lenient(z.object({ cancel: lenient(z.object({}).loose()), _meta: MetaSchema }).loose()),
    state: lenient(SessionStateSchema),
    cwd: z.string().nullish(),
    additionalDirectories: z.array(z.string()).nullish(),
    _meta: MetaSchema,
  })
  .loose();
export type SubagentUpdate = z.infer<typeof SubagentUpdateSchema>;

export const SessionMessageSchema = z
  .object({
    messageId: z.string(),
    senderSessionId: lenient(z.string()),
    recipientSessionId: lenient(z.string()),
    senderMessageId: lenient(z.string()),
    recipientMessageId: lenient(z.string()),
    content: ContentListSchema,
    _meta: MetaSchema,
  })
  .loose();
export type SessionMessage = z.infer<typeof SessionMessageSchema>;

export const SessionMessageChunkSchema = z
  .object({ messageId: z.string(), content: ContentBlockOrUnrecognisedSchema, _meta: MetaSchema })
  .loose();

/** Message, thought and session-message upserts share one shape: `content` replaces whole when present. */
export const MessageUpsertSchema = z
  .object({ messageId: z.string(), content: ContentListSchema, _meta: MetaSchema })
  .loose();
export type MessageUpsert = z.infer<typeof MessageUpsertSchema>;
