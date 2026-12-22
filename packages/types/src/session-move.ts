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
