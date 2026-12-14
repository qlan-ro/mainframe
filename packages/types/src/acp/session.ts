/**
 * Session setup and lifecycle (`initialize`, `session/new|list|resume|close|
 * prompt|cancel|set_title|delete`). Mirrors `mainframe-types/src/acp/session.rs`: client and
 * agent capabilities, MCP servers, system prompts, config options and
 * available commands stay opaque (`unknown`) because the facade reads only
 * the parts it acts on. Mainframe's own setup data rides
 * `_meta["_mainframe.dev"]` (`session-setup.ts`).
 */
import { z } from 'zod';
import { ContentBlockSchema } from './content.js';

export type SessionId = string;
export type ProtocolVersion = number;

/** The non-draft v2 schema at agent-client-protocol `6cfd016aa671` (`schema/v2/meta.json` `"version": 2`). */
export const PINNED_PROTOCOL_VERSION: ProtocolVersion = 2;

const MetaSchema = z.record(z.string(), z.unknown()).optional();

export const ImplementationSchema = z
  .object({
    name: z.string(),
    title: z.string().optional(),
    version: z.string(),
  })
  .loose();
export type Implementation = z.infer<typeof ImplementationSchema>;

export const InitializeRequestSchema = z
  .object({
    protocolVersion: z.number().int().nonnegative(),
    info: ImplementationSchema,
    capabilities: z.unknown().optional(),
    _meta: MetaSchema,
  })
  .loose();
export type InitializeRequest = z.infer<typeof InitializeRequestSchema>;

export const InitializeResponseSchema = z
  .object({
    protocolVersion: z.number().int().nonnegative(),
    info: ImplementationSchema,
    capabilities: z.unknown().optional(),
    authMethods: z.array(z.unknown()).optional(),
    _meta: MetaSchema,
  })
  .loose();
export type InitializeResponse = z.infer<typeof InitializeResponseSchema>;

export const NewSessionRequestSchema = z
  .object({
    /** Absolute, on the daemon's machine. */
    cwd: z.string(),
    additionalDirectories: z.array(z.string()).optional(),
    mcpServers: z.array(z.unknown()).optional(),
    systemPrompt: z.unknown().optional(),
    _meta: MetaSchema,
  })
  .loose();
export type NewSessionRequest = z.infer<typeof NewSessionRequestSchema>;

/** `configOptions` and `availableCommands` are each the session's complete list; omitted means none. */
export const NewSessionResponseSchema = z
  .object({
    sessionId: z.string(),
    configOptions: z.array(z.unknown()).optional(),
    availableCommands: z.array(z.unknown()).optional(),
    _meta: MetaSchema,
  })
  .loose();
export type NewSessionResponse = z.infer<typeof NewSessionResponseSchema>;

export const ListSessionsRequestSchema = z
  .object({
    /** Only sessions whose working directory is this absolute path. */
    cwd: z.string().optional(),
    /** An opaque `nextCursor` from an earlier page. */
    cursor: z.string().optional(),
    _meta: MetaSchema,
  })
  .loose();
export type ListSessionsRequest = z.infer<typeof ListSessionsRequestSchema>;

export const SessionInfoSchema = z
  .object({
    sessionId: z.string(),
    cwd: z.string(),
    title: z.string().nullish(),
    /** RFC 3339 time of the session's last activity. */
    updatedAt: z.string().nullish(),
    _meta: MetaSchema,
  })
  .loose();
export type SessionInfo = z.infer<typeof SessionInfoSchema>;

export const ListSessionsResponseSchema = z
  .object({
    sessions: z.array(SessionInfoSchema),
    /** Absent on the last page. */
    nextCursor: z.string().nullish(),
    _meta: MetaSchema,
  })
  .loose();
export type ListSessionsResponse = z.infer<typeof ListSessionsResponseSchema>;

export const CloseSessionRequestSchema = z
  .object({
    sessionId: z.string(),
    _meta: MetaSchema,
  })
  .loose();
export type CloseSessionRequest = z.infer<typeof CloseSessionRequestSchema>;

export const CloseSessionResponseSchema = z.object({ _meta: MetaSchema }).loose();
export type CloseSessionResponse = z.infer<typeof CloseSessionResponseSchema>;

/** Any session the profile can list, active on the connection or not. */
export const SetSessionTitleRequestSchema = z
  .object({
    sessionId: z.string(),
    title: z.string(),
    _meta: MetaSchema,
  })
  .loose();
export type SetSessionTitleRequest = z.infer<typeof SetSessionTitleRequestSchema>;

export const SetSessionTitleResponseSchema = z
  .object({
    /** The title as stored, which may differ from the one sent. */
    title: z.string(),
    _meta: MetaSchema,
  })
  .loose();
export type SetSessionTitleResponse = z.infer<typeof SetSessionTitleResponseSchema>;

export const DeleteSessionRequestSchema = z
  .object({
    sessionId: z.string(),
    _meta: MetaSchema,
  })
  .loose();
export type DeleteSessionRequest = z.infer<typeof DeleteSessionRequestSchema>;

export const DeleteSessionResponseSchema = z.object({ _meta: MetaSchema }).loose();
export type DeleteSessionResponse = z.infer<typeof DeleteSessionResponseSchema>;

/** The longest `idempotencyKey` the schema allows, in characters. */
export const IDEMPOTENCY_KEY_MAX_CHARS = 255;

/** One submission's key: the same on every attempt, never derived from its content. Omitted and `null` mean none. */
export const IdempotencyKeySchema = z.string().refine((key) => {
  const chars = [...key].length;
  return chars >= 1 && chars <= IDEMPOTENCY_KEY_MAX_CHARS;
}, 'idempotencyKey must be 1 to 255 characters');

export const PromptRequestSchema = z
  .object({
    sessionId: z.string(),
    prompt: z.array(ContentBlockSchema),
    idempotencyKey: IdempotencyKeySchema.nullish(),
    _meta: MetaSchema,
  })
  .loose();
export type PromptRequest = z.infer<typeof PromptRequestSchema>;

/** Sent only once the user message is inserted: `messageId` is the id its `user_message` update carries. */
export const PromptResponseSchema = z
  .object({
    messageId: z.string(),
    _meta: MetaSchema,
  })
  .loose();
export type PromptResponse = z.infer<typeof PromptResponseSchema>;

export const CancelSessionNotificationSchema = z
  .object({
    sessionId: z.string(),
    _meta: MetaSchema,
  })
  .loose();
export type CancelSessionNotification = z.infer<typeof CancelSessionNotificationSchema>;

export const ResumeSessionRequestSchema = z
  .object({
    sessionId: z.string(),
    /** Absolute, and the session's own working directory. */
    cwd: z.string(),
    additionalDirectories: z.array(z.string()).optional(),
    mcpServers: z.array(z.unknown()).optional(),
    /** Absent or null resumes state only; `{ type: 'start' }` replays all history first. */
    replayFrom: z.unknown().optional(),
    systemPrompt: z.unknown().optional(),
    _meta: MetaSchema,
  })
  .loose();
export type ResumeSessionRequest = z.infer<typeof ResumeSessionRequestSchema>;

export const ResumeSessionResponseSchema = z
  .object({
    configOptions: z.array(z.unknown()).optional(),
    availableCommands: z.array(z.unknown()).optional(),
    _meta: MetaSchema,
  })
  .loose();
export type ResumeSessionResponse = z.infer<typeof ResumeSessionResponseSchema>;
