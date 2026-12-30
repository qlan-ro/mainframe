/**
 * The `_mainframe.dev` parts of the ACP v2 prompt lifecycle: the send context a `session/prompt`
 * may carry, what the daemon advertises it honors, and the error data of a prompt that was not
 * inserted. Mirrors `mainframe-types/src/acp/extensions/prompt.rs` and `acp/prompt.rs`.
 */
import { z } from 'zod';
import { lenientArray, openString } from './open-values.js';

/** A prompt the daemon or its provider refused before inserting it: outside the JSON-RPC and ACP ranges. */
export const PROMPT_REFUSED = -31001;

/**
 * How a prompt meets running foreground work. Absent means `hold`. An idle session inserts it right away
 * under every value but `steer_only`. `steer` joins the running turn, or starts one past the queue and
 * any background agents; `steer_only` is refused when it cannot join one.
 */
export const PromptDeliverySchema = z.enum(['hold', 'steer', 'steer_only']);
export type PromptDelivery = z.infer<typeof PromptDeliverySchema>;

/** The most text one prompt's `turnContext` may carry, in UTF-8 bytes across all fields. */
export const TURN_CONTEXT_MAX_BYTES = 32 * 1024;

/**
 * What each part may hold when it is saved, in UTF-8 bytes. Together they fit in `TURN_CONTEXT_MAX_BYTES`.
 * Cloud enforces the first two (`mainframe-cloud/src/knowledge.rs`).
 */
export const TURN_CONTEXT_LIMITS = {
  projectInstructions: 8000,
  projectKnowledge: 16_000,
  projectMemory: 4000,
  globalMemory: 4000,
} as const;

/** The most text one file reference may carry, in UTF-8 bytes. */
export const FILE_REFERENCE_MAX_BYTES = 128 * 1024;

/** One text file the sender chose for one turn: its bare name, never a path, and its text. */
export const FileReferenceSchema = z.object({ name: z.string(), text: z.string() }).strict();
export type FileReference = z.infer<typeof FileReferenceSchema>;

/** A private specialist on another of the person's workers, by the IDs of the app that sends it. */
export const RemoteSpecialistSchema = z.object({
  workerId: z.string(),
  workerName: z.string(),
  projectId: z.string(),
  botId: z.string(),
  name: z.string(),
});
export type RemoteSpecialist = z.infer<typeof RemoteSpecialistSchema>;

/**
 * The sender's private context for one turn: the provider reads it, Mainframe never stores or shows it.
 * `projectInstructions` holds a shared project's team instructions, also when they are empty. They replace
 * the ones stored on the worker on that turn. `fileReference` has its own limit. Both reach a private
 * consult too, never a shared bot. `remoteSpecialists` goes to a coordinator, whose worker keeps the last
 * list for `handoff_propose`; it doesn't count against the limit.
 * `spoken` tells the agent that the person spoke the message and hears the answer.
 */
export const TurnContextSchema = z
  .object({
    globalMemory: z.string().optional(),
    projectMemory: z.string().optional(),
    projectKnowledge: z.array(z.string()).optional(),
    projectInstructions: z.string().optional(),
    fileReference: FileReferenceSchema.optional(),
    remoteSpecialists: z.array(RemoteSpecialistSchema).optional(),
    spoken: z.boolean().optional(),
  })
  .loose();
export type TurnContext = z.infer<typeof TurnContextSchema>;

/** A `session/prompt`'s `_meta["_mainframe.dev"]`. A plain ACP peer sends none of it. */
export const PromptSendMetaSchema = z
  .object({
    attachmentIds: z.array(z.string()).optional(),
    delivery: PromptDeliverySchema.optional(),
    turnContext: TurnContextSchema.optional(),
    /** The agent can read to answer, and change nothing. Refused while the session does other work. */
    readOnly: z.boolean().optional(),
  })
  .loose();
export type PromptSendMeta = z.infer<typeof PromptSendMetaSchema>;

/**
 * `capabilities.session.prompt._meta["_mainframe.dev"]`: the parts of the send context the daemon honors.
 * A delivery value this client does not know is skipped; a missing or malformed field is not honored.
 */
export const PromptCapabilitiesMetaSchema = z
  .object({
    delivery: lenientArray(PromptDeliverySchema).catch([]),
    attachmentIds: z.boolean().catch(false),
    turnContext: z.boolean().catch(false),
    fileReference: z.boolean().catch(false),
  })
  .loose();
export type PromptCapabilitiesMeta = z.infer<typeof PromptCapabilitiesMetaSchema>;

/** Why a prompt was answered `-32800` before insertion. A future reason is kept as it came. */
export const PROMPT_WITHDRAWALS = ['session_cancel', 'request_cancel', 'removed', 'closed'] as const;
export type PromptWithdrawal = (typeof PROMPT_WITHDRAWALS)[number] | (string & {});

/**
 * The withdrawn prompt as the daemon last queued it, edits from any device included: what its sender
 * gets back. `messageId` is its queue row's. Sent only to a connection that negotiated `queuedPrompts`.
 */
export const PromptDraftSchema = z
  .object({
    content: z.string(),
    attachmentIds: z.array(z.string()).optional(),
    messageId: z.string(),
    timestamp: z.string(),
  })
  .loose();
export type PromptDraft = z.infer<typeof PromptDraftSchema>;

/** A `-32800` answer's `data["_mainframe.dev"]`: the prompt was withdrawn, so the client keeps its text. */
export const PromptCancelledSchema = z
  .object({ withdrawn: openString(PROMPT_WITHDRAWALS), draft: PromptDraftSchema.optional().catch(undefined) })
  .loose();
export type PromptCancelled = z.infer<typeof PromptCancelledSchema>;

/**
 * `unarchive_native_session`: the provider archived the chat's session outside Mainframe (a Codex thread
 * archived in the Codex app); `POST /api/chats/:id/native-session/unarchive`, then retry.
 */
export const PromptRemedySchema = z.enum(['unarchive_native_session']);
export type PromptRemedy = z.infer<typeof PromptRemedySchema>;

/** A refused prompt's error `data["_mainframe.dev"]`: the refusal in the user's words and an action that clears it. */
export const PromptFailureSchema = z
  .object({
    reason: z.string(),
    remedy: PromptRemedySchema.optional().catch(undefined),
    /** The agent certainly did not get the prompt. Absent, it may have. */
    neverDelivered: z.boolean().optional().catch(undefined),
  })
  .loose();
export type PromptFailure = z.infer<typeof PromptFailureSchema>;
