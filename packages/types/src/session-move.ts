/**
 * Moving a chat to another worker or person: the limit both sides keep, and
 * the request an agent makes with the `mainframe` MCP server's
 * `chat_move_propose` tool. Nothing moves until the owner confirms.
 */
import { z } from 'zod';
import { parseToolResultObject } from './mcp-tool-result.js';

/** The largest set of Git changes a move may carry. */
export const MAX_MOVE_BYTES = 50 * 1024 * 1024;
export const MAX_MOVE_REASON_CHARS = 500;
export const MAX_MOVE_NEXT_STEP_CHARS = 2_000;
/** The most new files one move may leave on the source worker. */
export const MAX_MOVE_LEAVE_OUT = 200;

/**
 * New files that stay on the source worker: exact paths from the review's `unstaged` list, no patterns.
 * Send it beside the advert to the review, and in the `check` of the export, the commit and a member's offer.
 * The review answers with `git.leftOut`, the source's move link with `leftOut`, and `stage` takes `leftOut`.
 */
export interface MoveLeaveOut {
  leaveOut?: string[];
}

/** The tool's name as both adapters report it in the transcript. */
export const CHAT_MOVE_PROPOSE_TOOL = 'mcp__mainframe__chat_move_propose';

/** A destination as the agent named it. The desktop resolves the name. */
export const MoveTargetSchema = z.object({ kind: z.enum(['worker', 'member']), name: z.string().min(1) });
export type MoveTarget = z.infer<typeof MoveTargetSchema>;

/** `withdrawn`: a newer message overtook it. `declined`: the owner chose Not now. */
export const MoveRequestStatusSchema = z.enum(['pending', 'withdrawn', 'declined', 'accepted']);
export type MoveRequestStatus = z.infer<typeof MoveRequestStatusSchema>;

export const MoveRequestSchema = z.object({
  id: z.string().min(1),
  chatId: z.string().min(1),
  target: MoveTargetSchema.nullable(),
  reason: z.string(),
  /** What the agent does first once its chat runs on another of the owner's workers. */
  nextStep: z.string().nullable(),
  status: MoveRequestStatusSchema,
  createdAt: z.string(),
  decidedAt: z.string().nullable(),
});
export type MoveRequest = z.infer<typeof MoveRequestSchema>;

/** Why Git could not reach or copy a remote with a worker's own sign-in. */
export const GitRemoteFailureSchema = z.enum(['noAccess', 'offline', 'folderNotEmpty', 'folderUnavailable', 'failed']);
export type GitRemoteFailure = z.infer<typeof GitRemoteFailureSchema>;

/** The destination's fetch before a review. A failed one does not stop the review. */
export const MoveFetchSchema = z.object({
  status: z.enum(['updated', 'noRemote', 'failed']),
  reason: GitRemoteFailureSchema.nullable(),
});
export type MoveFetch = z.infer<typeof MoveFetchSchema>;

/** `percent` counts within `phase` and is null until Git reports one. */
export const CloneProgressSchema = z.object({
  phase: z.enum(['connecting', 'receiving', 'resolving', 'checkingOut']),
  percent: z.number().nullable(),
});
export type CloneProgress = z.infer<typeof CloneProgressSchema>;

const cloneBase = { id: z.string().min(1), url: z.string(), folder: z.string() };

/** A project being cloned onto a worker. Poll it until `status` leaves `running`. */
export const ProjectCloneSchema = z.discriminatedUnion('status', [
  z.object({ ...cloneBase, status: z.literal('running'), progress: CloneProgressSchema }),
  z.object({ ...cloneBase, status: z.literal('done'), projectId: z.string().min(1) }),
  z.object({
    ...cloneBase,
    status: z.literal('failed'),
    failure: z.object({ reason: GitRemoteFailureSchema, message: z.string() }),
  }),
  z.object({ ...cloneBase, status: z.literal('cancelled') }),
]);
export type ProjectClone = z.infer<typeof ProjectCloneSchema>;

/** Absent on a chat with no next step, or whose step already went out. */
export const NextStepOutcomeSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('sent') }),
  z.object({ status: z.literal('failed'), error: z.string() }),
]);
export type NextStepOutcome = z.infer<typeof NextStepOutcomeSchema>;

/** What `chat_move_propose` returns. The worker keeps the request's later status. */
export const MoveProposeResultSchema = z.object({
  requestId: z.string().min(1),
  status: z.literal('pending'),
  note: z.string(),
});
export type MoveProposeResult = z.infer<typeof MoveProposeResultSchema>;

/** The request in a `chat_move_propose` result's text, or null for anything else. */
export function parseMoveProposeResult(text: string): MoveProposeResult | null {
  return parseToolResultObject(text, MoveProposeResultSchema);
}
