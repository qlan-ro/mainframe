/**
 * Minimal subset of the daemon chat REST API needed for Phase 1.
 * All routes are unauthenticated when called from localhost (daemon auth middleware
 * isLocalhost() bypass confirmed in packages/core/src/server/middleware/auth.ts).
 */
import type {
  Chat,
  ChatSegment,
  ClaudeWorkflowAgentFiles,
  ClaudeWorkflowRun,
  SessionTuning,
  ExecutionMode,
  ForkChatRequest,
  PermissionMode,
  QueueCancelReason,
  QueueCancelResponse,
  SwitchProviderBody,
} from '@qlan-ro/mainframe-types';
import { SwitchProviderBodySchema } from '@qlan-ro/mainframe-types';
import { ApiRequestError, apiBase, request, requestEmpty } from './http';

/** Body for PATCH /api/chats/:id/config — adapter / model / permission / plan. */
export interface ChatConfigPatch {
  adapterId?: string;
  model?: string;
  permissionMode?: ExecutionMode;
  planMode?: boolean;
}

/**
 * Set adapter / model / permission-mode / plan-mode (the config the daemon
 * applies to the next run). Mirrors the desktop `updateChatConfig` REST call.
 * Returns the updated chat.
 */
export const setChatConfig = (port: number, chatId: string, body: ChatConfigPatch): Promise<Chat> =>
  request<Chat>('PATCH', `${apiBase(port)}/api/chats/${chatId}/config`, body);

export const getChatTurnHealth = (port: number, chatId: string): Promise<{ stalled: boolean }> =>
  request('GET', `${apiBase(port)}/api/chats/${chatId}/turn-health`);

/** Workflow-run seed for the facade path — the transcript itself arrives over `/acp/{profile}`. */
export const getChatWorkflowRuns = (port: number, chatId: string): Promise<ClaudeWorkflowRun[]> =>
  request<ClaudeWorkflowRun[]>('GET', `${apiBase(port)}/api/chats/${chatId}/workflow-runs`);

/** One workflow agent's saved files (its Agent tab, W8): which exist, its prompt, and the journal's start and result. */
export const getWorkflowAgentFiles = (
  port: number,
  chatId: string,
  runId: string,
  agentId: string,
): Promise<ClaudeWorkflowAgentFiles> =>
  request<ClaudeWorkflowAgentFiles>(
    'GET',
    `${apiBase(port)}/api/chats/${chatId}/workflow-runs/${encodeURIComponent(runId)}/agents/${encodeURIComponent(agentId)}`,
  );

// ── Degraded-chat recovery (missing transcript / missing worktree) ──────────

/** Forget the dead CLI session; the next send spawns fresh in the same chat row. */
export const continueChatHere = (port: number, chatId: string): Promise<void> =>
  requestEmpty('POST', `${apiBase(port)}/api/chats/${chatId}/continue-here`);

/** Re-add the deleted worktree at its stored path from the stored branch (409 when the branch is gone). */
export const recreateChatWorktree = (port: number, chatId: string): Promise<void> =>
  requestEmpty('POST', `${apiBase(port)}/api/chats/${chatId}/recreate-worktree`);

/** Detach the chat from its deleted worktree and rebind it to the project root. */
export const continueChatInProjectRoot = (port: number, chatId: string): Promise<void> =>
  requestEmpty('POST', `${apiBase(port)}/api/chats/${chatId}/continue-in-project-root`);

/** The chat record (model, effort, planMode, permissionMode, adapterId, isRunning, …). */
export const getChat = (port: number, chatId: string): Promise<Chat> =>
  request<Chat>('GET', `${apiBase(port)}/api/chats/${chatId}`);

/** Whether the active daemon still has the chat. Only its own 404 is a no; anything else throws. */
export async function chatExists(chatId: string): Promise<boolean> {
  try {
    await request<Chat>('GET', `${apiBase()}/api/chats/${chatId}`);
    return true;
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) return false;
    throw error;
  }
}

/**
 * Persist a tuning patch (effort + fast/ultracode/adaptiveThinking — the only
 * REST-settable config). Tri-state: undefined skips, null clears, value sets.
 * Returns the updated chat.
 */
export const setChatTuning = (port: number, chatId: string, tuning: SessionTuning): Promise<Chat> =>
  request<Chat>('PATCH', `${apiBase(port)}/api/chats/${chatId}/tuning`, tuning);

export const resumeChat = (
  port: number,
  chatId: string,
  options?: { waitFor: 'transcript'; initialWindow?: boolean },
): Promise<void> =>
  requestEmpty(
    'POST',
    `${apiBase(port)}/api/chats/${chatId}/resume${options ? `?waitFor=transcript${options.initialWindow ? '&initialWindow=true' : ''}` : ''}`,
  );

/** Mark the chat's workspace trusted in ~/.claude.json (silences the untrusted-workspace advisory). */
export const trustWorkspace = (port: number, chatId: string): Promise<void> =>
  requestEmpty('POST', `${apiBase(port)}/api/chats/${chatId}/trust-workspace`);

export const resumeQueuedMessages = (port: number, chatId: string): Promise<void> =>
  requestEmpty('POST', `${apiBase(port)}/api/chats/${chatId}/queue/resume`);

/**
 * Send the clicked row of a queue held by the provider's work, even though that work may still be running.
 * The daemon refuses (HTTP 409) when the row is no longer the head the hold is about.
 */
export const sendHeldQueueNow = (port: number, chatId: string, messageId: string): Promise<void> =>
  requestEmpty('POST', `${apiBase(port)}/api/chats/${chatId}/queue/send-now`, { messageId });

export const confirmQueuedMessage = (port: number, chatId: string, messageId: string): Promise<void> =>
  requestEmpty('POST', `${apiBase(port)}/api/chats/${chatId}/queue/${encodeURIComponent(messageId)}/confirm`);

export type InterruptOutcome = 'stopped' | 'forceStopped' | 'nothingToStop';

export const interruptChat = (port: number, chatId: string): Promise<void> =>
  requestEmpty('POST', `${apiBase(port)}/api/chats/${chatId}/interrupt`);

export const interruptCodex = (port: number, chatId: string): Promise<{ outcome: InterruptOutcome }> =>
  request('POST', `${apiBase(port)}/api/chats/${chatId}/interrupt`);

export const editQueuedMessage = (port: number, chatId: string, messageId: string, content: string): Promise<void> =>
  requestEmpty('PATCH', `${apiBase(port)}/api/chats/${chatId}/queue/${messageId}`, { content });

/** What became of a Remove: taken back, or why not (`QueueCancelReason`). */
export type QueueCancelOutcome = 'cancelled' | QueueCancelReason;

/**
 * Take a queued message back before the CLI consumes it, or learn why it could
 * not be. A daemon from before that answer existed sends no data; it is read as
 * taken back, because losing the text is worse than offering it again (and a
 * message that reached the conversation is never offered). A refusal without a
 * reason (an older daemon) is `unknown`: only the daemon can say it was sent.
 */
export async function cancelQueuedMessage(
  port: number,
  chatId: string,
  messageId: string,
): Promise<QueueCancelOutcome> {
  const data = await request<Partial<QueueCancelResponse> | undefined>(
    'DELETE',
    `${apiBase(port)}/api/chats/${chatId}/queue/${messageId}`,
  );
  if (data?.cancelled !== false) return 'cancelled';
  return data.reason ?? 'unknown';
}

/**
 * Full (untruncated) output for a tool call, fetched on demand for long results.
 * `agentId` names the saved sub-agent whose transcript holds the call.
 */
export async function getToolResultContent(
  port: number,
  chatId: string,
  toolUseId: string,
  agentId?: string,
): Promise<string> {
  const query = agentId ? `?agent=${encodeURIComponent(agentId)}` : '';
  const { content } = await request<{ content: string }>(
    'GET',
    `${apiBase(port)}/api/chats/${chatId}/tool-result/${toolUseId}${query}`,
  );
  return content;
}

// ── Sessions sidebar additions ─────────────────────────────────────────────

export interface CreateChatBody {
  /**
   * Exactly one of `projectId` or `noProject: true` — the daemon rejects a
   * body carrying both or neither (todo #346).
   */
  projectId?: string;
  noProject?: boolean;
  adapterId: string;
  model?: string;
  /**
   * Draft permission mode. Accepts `'plan'` (the draft picker can select it);
   * the daemon route maps it onto the new chat. Wider than {@link ExecutionMode}
   * to carry the picker's full {@link PermissionMode} intent.
   */
  permissionMode?: PermissionMode;
  worktreePath?: string;
  branchName?: string;
  /** Excluded from default listings, refuses pin/tag/archive/unarchive; removed via `discardChat` (todo #346). */
  temporary?: boolean;
}

/**
 * List all chats, with optional server-side filters.
 * Tags and synthetic are comma-joined single params: ?tags=a,b&synthetic=c,d
 * (daemon splits on commas; repeated params would become an array and 400)
 */
export function listChats(
  port: number,
  q?: { project?: string; tags?: string[]; synthetic?: string[]; includeTemporary?: boolean },
): Promise<Chat[]> {
  const url = new URL(`${apiBase(port)}/api/chats`);
  if (q?.project !== undefined) url.searchParams.set('project', q.project);
  if (q?.tags?.length) url.searchParams.set('tags', q.tags.join(','));
  if (q?.synthetic?.length) url.searchParams.set('synthetic', q.synthetic.join(','));
  if (q?.includeTemporary) url.searchParams.set('includeTemporary', 'true');
  return request<Chat[]>('GET', url.toString());
}

/** Create a new daemon chat session. */
export const createChat = (port: number, body: CreateChatBody): Promise<Chat> =>
  request<Chat>('POST', `${apiBase(port)}/api/chats`, body);

/** Rename a chat (PATCH /api/chats/:id/title). */
export const renameChat = (port: number, chatId: string, title: string): Promise<Chat> =>
  request<Chat>('PATCH', `${apiBase(port)}/api/chats/${chatId}/title`, { title });

/** Pin or unpin a chat (PATCH /api/chats/:id/pinned). */
export const pinChat = (port: number, chatId: string, pinned: boolean): Promise<Chat> =>
  request<Chat>('PATCH', `${apiBase(port)}/api/chats/${chatId}/pinned`, { pinned });

/**
 * Archive a chat.
 * deleteWorktree defaults to TRUE server-side — only send the query param when false.
 */
export function archiveChat(port: number, chatId: string, deleteWorktree: boolean): Promise<void> {
  const base = `${apiBase(port)}/api/chats/${chatId}/archive`;
  const url = deleteWorktree ? base : `${base}?deleteWorktree=false`;
  return requestEmpty('POST', url);
}

/** Unarchive a chat (POST /api/chats/:id/unarchive). */
export const unarchiveChat = (port: number, chatId: string): Promise<Chat> =>
  request<Chat>('POST', `${apiBase(port)}/api/chats/${chatId}/unarchive`);

/**
 * Unarchive the chat's provider session (a Codex thread archived in the Codex
 * app) so a send can continue it. The remedy a refused prompt offers.
 */
export const unarchiveNativeSession = (port: number, chatId: string): Promise<void> =>
  requestEmpty('POST', `${apiBase(port)}/api/chats/${encodeURIComponent(chatId)}/native-session/unarchive`);

/**
 * Delete a temporary chat and its scratch working directory. 409s for a
 * non-temporary chat — always route by the chat's `temporary` flag before
 * calling this instead of `archiveChat` (todo #346).
 */
export const discardChat = (port: number, chatId: string): Promise<void> =>
  requestEmpty('POST', `${apiBase(port)}/api/chats/${chatId}/discard`);

/**
 * Cancel a message the daemon holds for `chatId` until its turn ends (an
 * agent's `chat_send`, or a task result). 404s once it was delivered.
 */
export const cancelAgentOutboxEntry = (port: number, chatId: string, entryId: string): Promise<void> =>
  requestEmpty(
    'DELETE',
    `${apiBase(port)}/api/chats/${encodeURIComponent(chatId)}/agent-outbox/${encodeURIComponent(entryId)}`,
  );

/**
 * Branch a chat's conversation into a new chat (todo #343). No body forks
 * the whole chat; `{ fromMessageId }` forks immediately before that sent
 * user message. The daemon rejects unknown body fields. On failure the
 * daemon's `fail` message (adapter name, or the reason from the Behavior
 * list) surfaces via `ApiRequestError.message`.
 */
export const forkChat = (port: number, chatId: string, body?: ForkChatRequest): Promise<Chat> =>
  request<Chat>('POST', `${apiBase(port)}/api/chats/${chatId}/fork`, body);

/**
 * Open (or reveal) a chat's side chat (todo #344). Idempotent — a parent with
 * an existing side chat returns that one rather than creating a second. No
 * body; the daemon's `deny_unknown_fields` empty struct accepts either no
 * body or `{}`. On failure (404 unknown parent, 409 archived/side-chat
 * parent/missing directory) the daemon's `fail` message surfaces via
 * `ApiRequestError.message`.
 */
export const openSideChat = (port: number, parentChatId: string): Promise<Chat> =>
  request<Chat>('POST', `${apiBase(port)}/api/chats/${parentChatId}/side-chat`);

/**
 * Continue a chat on another provider. The daemon kills the current CLI and
 * spawns nothing; the next send carries the context handoff. The body is
 * validated before it leaves, and a refusal (turn running, queued messages,
 * background work, …) surfaces via `ApiRequestError.message`.
 */
export const switchChatProvider = (port: number, chatId: string, body: SwitchProviderBody): Promise<Chat> =>
  request<Chat>('POST', `${apiBase(port)}/api/chats/${chatId}/switch-provider`, SwitchProviderBodySchema.parse(body));

/** The chat's provider segments, in order. */
export const getChatSegments = (port: number, chatId: string): Promise<ChatSegment[]> =>
  request<ChatSegment[]>('GET', `${apiBase(port)}/api/chats/${chatId}/segments`);
