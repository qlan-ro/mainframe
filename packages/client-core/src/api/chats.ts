import type { CreateQuery, ClientAbortSignal } from './http-port';
/**
 * Minimal subset of the daemon chat REST API needed for Phase 1.
 * All routes are unauthenticated when called from localhost (daemon auth middleware
 * isLocalhost() bypass confirmed in packages/core/src/server/middleware/auth.ts).
 */
import type {
  ArchiveChatResult,
  Chat,
  ChatSegment,
  ClaudeWorkflowAgentFiles,
  ClaudeWorkflowRun,
  ControlRequest,
  ExecutionMode,
  ForkChatRequest,
  IdleArchiveRequest,
  SwitchProviderBody,
} from '@qlan-ro/mainframe-types';
import { SwitchProviderBodySchema } from '@qlan-ro/mainframe-types';
import type { WorktreeCheck } from '../sessions/worktree-removal';
import { CANNOT_CHECK_IDLE } from '../sessions/view-model/archive-decision';
import { ApiRequestError } from './http';
import type { createHttpClient } from './http';
import { stoppedChats } from './stopped-chats';

export interface ChatConfigPatch {
  adapterId?: string;
  model?: string;
  permissionMode?: ExecutionMode;
  planMode?: boolean;
}
type ChatHttp = Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestEmpty'>;

export function createChatsApi(http: ChatHttp, createQuery: CreateQuery, normalizeUrl: (url: string) => string) {
  return {
    ...chatConfiguration(http),
    ...workflowRequests(http),
    ...worktreeRequests(http),
    ...stoppedChats(http),
    ...chatLookup(http, createQuery, normalizeUrl),
    ...chatControls(http),
    ...chatDetails(http),
    ...chatArchiving(http),
    ...chatActions(http),
  };
}

function chatConfiguration(http: ChatHttp) {
  /**
   * Set adapter / model / permission-mode / plan-mode (the config the daemon
   * applies to the next run). Mirrors the desktop `updateChatConfig` REST call.
   * Returns the updated chat.
   */
  const setChatConfig = (port: number, chatId: string, body: ChatConfigPatch): Promise<Chat> =>
    http.request<Chat>('PATCH', `${http.apiBase(port)}/api/chats/${chatId}/config`, body);

  const getChatTurnHealth = (port: number, chatId: string): Promise<{ stalled: boolean }> =>
    http.request('GET', `${http.apiBase(port)}/api/chats/${chatId}/turn-health`);

  return { setChatConfig, getChatTurnHealth };
}

function workflowRequests(http: ChatHttp) {
  /** Workflow-run seed for the facade path — the transcript itself arrives over `/acp/{profile}`. */
  const getChatWorkflowRuns = (port: number, chatId: string): Promise<ClaudeWorkflowRun[]> =>
    http.request<ClaudeWorkflowRun[]>('GET', `${http.apiBase(port)}/api/chats/${chatId}/workflow-runs`);

  /** One workflow agent's saved files (its Agent tab, W8): which exist, its prompt, and the journal's start and result. */
  const getWorkflowAgentFiles = (
    port: number,
    chatId: string,
    runId: string,
    agentId: string,
  ): Promise<ClaudeWorkflowAgentFiles> =>
    http.request<ClaudeWorkflowAgentFiles>(
      'GET',
      `${http.apiBase(port)}/api/chats/${chatId}/workflow-runs/${encodeURIComponent(runId)}/agents/${encodeURIComponent(agentId)}`,
    );

  return { getChatWorkflowRuns, getWorkflowAgentFiles };
}

function worktreeRequests(http: ChatHttp) {
  // ── Degraded-chat recovery (missing transcript / missing worktree) ──────────

  /** Forget the dead CLI session; the next send spawns fresh in the same chat row. */
  const continueChatHere = (port: number, chatId: string): Promise<void> =>
    http.requestEmpty('POST', `${http.apiBase(port)}/api/chats/${chatId}/continue-here`);

  /** Re-add the deleted worktree at its stored path from the stored branch (409 when the branch is gone). */
  const recreateChatWorktree = (port: number, chatId: string): Promise<void> =>
    http.requestEmpty('POST', `${http.apiBase(port)}/api/chats/${chatId}/recreate-worktree`);

  /** Detach the chat from its deleted worktree and rebind it to the project root. */
  const continueChatInProjectRoot = (port: number, chatId: string): Promise<void> =>
    http.requestEmpty('POST', `${http.apiBase(port)}/api/chats/${chatId}/continue-in-project-root`);

  return { continueChatHere, recreateChatWorktree, continueChatInProjectRoot };
}

interface ChatQuery {
  project?: string;
  tags?: string[];
  synthetic?: string[];
  includeTemporary?: boolean;
  recent?: number;
  keep?: string[];
  descendants?: string;
  /** Only these chats, with the chats they were delegated from. */
  ids?: string[];
}

function chatLookup(http: ChatHttp, createQuery: CreateQuery, normalizeUrl: (url: string) => string) {
  /** The chat record (model, effort, planMode, permissionMode, adapterId, isRunning, …). */
  const getChat = (port: number, chatId: string): Promise<Chat> =>
    http.request<Chat>('GET', `${http.apiBase(port)}/api/chats/${chatId}`);

  /** Whether the active daemon still has the chat. Only its own 404 is a no; anything else throws. */
  async function chatExists(chatId: string): Promise<boolean> {
    try {
      await http.request<Chat>('GET', `${http.apiBase()}/api/chats/${chatId}`);
      return true;
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 404) return false;
      throw error;
    }
  }

  // ── Sessions sidebar additions ─────────────────────────────────────────────

  /**
   * List all chats, with optional server-side filters.
   * Tags and synthetic are comma-joined single params: ?tags=a,b&synthetic=c,d
   * (daemon splits on commas; repeated params would become an array and 400)
   */
  function listChats(port: number, q?: ChatQuery, signal?: ClientAbortSignal): Promise<Chat[]> {
    const query = createQuery();
    if (q?.project !== undefined) query.set('project', q.project);
    if (q?.tags?.length) query.set('tags', q.tags.join(','));
    if (q?.synthetic?.length) query.set('synthetic', q.synthetic.join(','));
    if (q?.descendants) query.set('descendants', q.descendants);
    if (q?.ids?.length) query.set('ids', q.ids.join(','));
    if (q?.recent) query.set('recent', String(q.recent));
    if (q?.keep?.length) query.set('keep', q.keep.join(','));
    if (q?.includeTemporary) query.set('includeTemporary', 'true');
    const params = query.toString();
    const url = normalizeUrl(`${http.apiBase(port)}/api/chats`);
    return http.request<Chat[]>('GET', params ? `${url}?${params}` : url, undefined, signal);
  }

  return { getChat, chatExists, listChats };
}

function chatControls(http: ChatHttp) {
  const resumeChat = (
    port: number,
    chatId: string,
    options?: { waitFor: 'transcript'; initialWindow?: boolean },
  ): Promise<void> =>
    http.requestEmpty(
      'POST',
      `${http.apiBase(port)}/api/chats/${chatId}/resume${options ? `?waitFor=transcript${options.initialWindow ? '&initialWindow=true' : ''}` : ''}`,
    );

  /** Mark the chat's workspace trusted in ~/.claude.json (silences the untrusted-workspace advisory). */
  const trustWorkspace = (port: number, chatId: string): Promise<void> =>
    http.requestEmpty('POST', `${http.apiBase(port)}/api/chats/${chatId}/trust-workspace`);

  /**
   * Full (untruncated) output for a tool call, fetched on demand for long results.
   * `agentId` names the saved sub-agent whose transcript holds the call.
   */
  async function getToolResultContent(
    port: number,
    chatId: string,
    toolUseId: string,
    agentId?: string,
  ): Promise<string> {
    const query = agentId ? `?agent=${encodeURIComponent(agentId)}` : '';
    const { content } = await http.request<{ content: string }>(
      'GET',
      `${http.apiBase(port)}/api/chats/${chatId}/tool-result/${toolUseId}${query}`,
    );
    return content;
  }

  return { resumeChat, trustWorkspace, getToolResultContent };
}

export interface ChatTextHit {
  id: string;
  role: 'user' | 'assistant';
  snippet: string;
}

export interface ChatTextAnswer {
  hits: ChatTextHit[];
  /** Chats that couldn't be read. */
  skipped: number;
}

function chatDetails(http: ChatHttp) {
  /** Pin or unpin a chat (PATCH /api/chats/:id/pinned). */
  const pinChat = (port: number, chatId: string, pinned: boolean): Promise<Chat> =>
    http.request<Chat>('PATCH', `${http.apiBase(port)}/api/chats/${chatId}/pinned`, { pinned });

  /** The chat's provider segments, in order. */
  const getChatSegments = (port: number, chatId: string): Promise<ChatSegment[]> =>
    http.request<ChatSegment[]>('GET', `${http.apiBase(port)}/api/chats/${chatId}/segments`);

  /** What the chat waits on the person for, or null. */
  const getPendingRequest = (port: number, chatId: string): Promise<ControlRequest | null> =>
    http.request<ControlRequest | null>('GET', `${http.apiBase(port)}/api/chats/${chatId}/pending-permission`);

  /** The latest place each of up to 24 chats says `query`, archived ones included. */
  const searchChatText = (
    port: number,
    ids: string[],
    query: string,
    signal?: ClientAbortSignal,
  ): Promise<ChatTextAnswer> =>
    http.request<ChatTextAnswer>('POST', `${http.apiBase(port)}/api/chats/search/text`, { ids, query }, signal);

  return { pinChat, getChatSegments, getPendingRequest, searchChatText };
}

function chatArchiving(http: ChatHttp) {
  // The flag is always sent: daemons before the removal guard deleted the worktree when it was absent.
  async function archiveChat(port: number, chatId: string, deleteWorktree: boolean): Promise<ArchiveChatResult> {
    const url = `${http.apiBase(port)}/api/chats/${chatId}/archive?deleteWorktree=${deleteWorktree}`;
    const result = await http.request<ArchiveChatResult | undefined>('POST', url);
    return { worktree: result?.worktree ?? null };
  }

  /** A route of its own: a daemon without it refuses, where `archive` ignores a condition it doesn't know. */
  async function archiveIdleChat(port: number, chatId: string, seen: IdleArchiveRequest): Promise<void> {
    try {
      await http.requestEmpty('POST', `${http.apiBase(port)}/api/chats/${chatId}/archive-idle`, seen);
    } catch (error) {
      if (!(error instanceof ApiRequestError) || error.status !== 404) throw error;
      throw new Error(CANNOT_CHECK_IDLE);
    }
  }

  /** Whether an archive could delete the chat's worktree without losing work. */
  const checkArchive = (port: number, chatId: string): Promise<WorktreeCheck> =>
    http.request<WorktreeCheck>('GET', `${http.apiBase(port)}/api/chats/${encodeURIComponent(chatId)}/archive-check`);

  /** Unarchive a chat (POST /api/chats/:id/unarchive). */
  const unarchiveChat = (port: number, chatId: string): Promise<Chat> =>
    http.request<Chat>('POST', `${http.apiBase(port)}/api/chats/${chatId}/unarchive`);

  /**
   * Unarchive the chat's provider session (a Codex thread archived in the Codex
   * app) so a send can continue it. The remedy a refused prompt offers.
   */
  const unarchiveNativeSession = (port: number, chatId: string): Promise<void> =>
    http.requestEmpty('POST', `${http.apiBase(port)}/api/chats/${encodeURIComponent(chatId)}/native-session/unarchive`);

  /**
   * Delete a temporary chat and its scratch working directory. 409s for a
   * non-temporary chat — always route by the chat's `temporary` flag before
   * calling this instead of `archiveChat` (todo #346).
   */
  const discardChat = (port: number, chatId: string): Promise<void> =>
    http.requestEmpty('POST', `${http.apiBase(port)}/api/chats/${chatId}/discard`);

  return { archiveChat, archiveIdleChat, checkArchive, unarchiveChat, unarchiveNativeSession, discardChat };
}

function chatActions(http: ChatHttp) {
  const agentOutboxEntryUrl = (port: number, chatId: string, entryId: string) =>
    `${http.apiBase(port)}/api/chats/${encodeURIComponent(chatId)}/agent-outbox/${encodeURIComponent(entryId)}`;

  /**
   * Cancel a message the daemon holds for `chatId` until its turn ends (an
   * agent's `chat_send`, or a task result). 404s once it was delivered.
   */
  const cancelAgentOutboxEntry = (port: number, chatId: string, entryId: string): Promise<void> =>
    http.requestEmpty('DELETE', agentOutboxEntryUrl(port, chatId, entryId));

  /** Ask the daemon to deliver a stalled task result again. 409s while it is still queued. */
  const retryAgentOutboxEntry = (port: number, chatId: string, entryId: string): Promise<void> =>
    http.requestEmpty('POST', agentOutboxEntryUrl(port, chatId, entryId));

  /**
   * Branch a chat's conversation into a new chat (todo #343). No body forks
   * the whole chat; `{ fromMessageId }` forks immediately before that sent
   * user message. The daemon rejects unknown body fields. On failure the
   * daemon's `fail` message (adapter name, or the reason from the Behavior
   * list) surfaces via `ApiRequestError.message`.
   */
  const forkChat = (port: number, chatId: string, body?: ForkChatRequest): Promise<Chat> =>
    http.request<Chat>('POST', `${http.apiBase(port)}/api/chats/${chatId}/fork`, body);

  /**
   * Open (or reveal) a chat's side chat (todo #344). Idempotent — a parent with
   * an existing side chat returns that one rather than creating a second. No
   * body; the daemon's `deny_unknown_fields` empty struct accepts either no
   * body or `{}`. On failure (404 unknown parent, 409 archived/side-chat
   * parent/missing directory) the daemon's `fail` message surfaces via
   * `ApiRequestError.message`.
   */
  const openSideChat = (port: number, parentChatId: string): Promise<Chat> =>
    http.request<Chat>('POST', `${http.apiBase(port)}/api/chats/${parentChatId}/side-chat`);

  /**
   * Continue a chat on another provider. The daemon kills the current CLI and
   * spawns nothing; the next send carries the context handoff. The body is
   * validated before it leaves, and a refusal (turn running, queued messages,
   * background work, …) surfaces via `ApiRequestError.message`.
   */
  const switchChatProvider = (port: number, chatId: string, body: SwitchProviderBody): Promise<Chat> =>
    http.request<Chat>(
      'POST',
      `${http.apiBase(port)}/api/chats/${chatId}/switch-provider`,
      SwitchProviderBodySchema.parse(body),
    );

  return { cancelAgentOutboxEntry, retryAgentOutboxEntry, forkChat, openSideChat, switchChatProvider };
}
