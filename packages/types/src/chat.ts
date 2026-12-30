import type { ToolCallTiming } from './tool-call-timing.js';
import type { CommandExecutionMetadata } from './command-execution.js';
import type { SessionMention } from './context.js';
import type { BackgroundActivity } from './background-task.js';
import type { DetectedPr, ControlRequest, EffortLevel } from './adapter.js';
import type { ProviderSwitchMarker } from './segment.js';
import type { ExecutionMode, PermissionMode } from './settings.js';
import type { LeafContent } from './content.js';
import type { ComputerQuestion } from './computer.js';
import type { TaskKey } from './task.js';
import type { UnattendedQuestions } from './unattended.js';
import type { AgentOutboxEntry, ChatDelegation } from './orchestration.js';
import type { DiffHunk, ToolResultImage } from './tool-result.js';

export type VendorSessionId = string;

export interface TodoItem {
  content: string;
  status: 'pending' | 'in_progress' | 'completed';
  activeForm: string;
  /** Only a provider that ranks its steps sets one. */
  priority?: 'high' | 'medium' | 'low';
}

export type ChatEffort = EffortLevel; // back-compat alias for existing imports

/**
 * Per-chat / per-session tuning override. Tri-state per field:
 *   undefined → absent from this partial (PATCH); leave as-is
 *   null      → explicitly inherit (provider default → model default)
 *   value     → concrete override
 */
export interface SessionTuning {
  effort?: EffortLevel | null;
  fast?: boolean | null;
  ultracode?: boolean | null;
  adaptiveThinking?: boolean | null;
}

/** Fully resolved, capability-clamped config. `effort: null` → model has no effort control. */
export interface ResolvedTuning {
  effort: EffortLevel | null;
  fast: boolean;
  ultracode: boolean;
  adaptiveThinking: boolean;
}

/** Mirrors `MovedTo` in Rust. */
export interface MovedTo {
  /** `worker:`, `workspace:` or `member:` and the id of the one that has it. */
  to: string;
  /** The chat it became on the owner's own other worker, once it is there. It stands for this one in every list. */
  chatId?: string;
}

/** Times are epoch ms. A chat at its limit goes on by itself at `resetsAt` unless it waits for the person. */
export type StoppedBy =
  | { by: 'limit'; resetsAt?: number; waitsForYou: boolean }
  | { by: 'restart'; at: number }
  /** The provider refused the login on the chat's computer. */
  | { by: 'signedOut' };

export interface Chat extends UnattendedQuestions {
  id: string;
  adapterId: string;
  projectId: string;
  title?: string;
  claudeSessionId?: VendorSessionId;
  sessionFilePath?: string;
  model?: string;
  permissionMode?: ExecutionMode;
  effectivePermissionMode?: PermissionMode;
  /** What the live session's next turn runs at; null while it cannot tell, absent without one. */
  sessionEffort?: EffortLevel | null;
  planMode?: boolean;
  status: 'active' | 'paused' | 'ended' | 'archived';
  createdAt: string;
  updatedAt: string;
  totalCost: number;
  totalTokensInput: number;
  totalTokensOutput: number;
  lastContextTokensInput: number;
  /**
   * Last CLI-reported context usage (`get_context_usage` after each turn):
   * tokens in the window / usable window size. This is the authoritative pair
   * for the context meter when no live report is in memory — unlike
   * `lastContextTokensInput` ÷ a catalog window, which is a guess.
   */
  lastContextTotalTokens?: number;
  lastContextMaxTokens?: number;
  contextFiles?: string[];
  mentions?: SessionMention[];
  modifiedFiles?: string[];
  worktreePath?: string;
  branchName?: string;
  baseBranch?: string;
  /**
   * A non-project chat's directory on the daemon's machine, which `session/resume`
   * names as `cwd`. A side chat shares its parent's, and a chat an agent launched
   * beside its own shares that chat's. Absent for a project chat.
   */
  scratchPath?: string;
  /** A named project's folder when this chat first started. An explicit worktree takes precedence. */
  boundProjectPath?: string;
  /** Further linked folders on this worker the session reads beside `boundProjectPath`; fixed at creation. */
  inputFolders?: string[];
  processState?: 'working' | 'idle' | null;
  displayStatus?: 'idle' | 'working' | 'waiting';
  waitingReason?: 'permission' | 'question' | 'plan';
  /** The question, command or file asked about, up to 4,000 characters. It can hold a secret: never store it. */
  waitingText?: string;
  requiresFullReview?: boolean;
  /** When the last run failed. Cleared as soon as a new run starts. */
  failedAt?: string;
  /** Why it failed, in one plain line without raw output or secrets. Absent for a temporary chat. */
  failureReason?: string;
  /** What cut the last run off, while the chat waits to go on. */
  stoppedBy?: StoppedBy;
  lastAnswer?: string;
  /** What came out of the last run, in one sentence. Written when it ended while nobody looked. */
  outcome?: string;
  /** When the session was brought in from the terminal: what is older was said there. */
  importedAt?: string;
  /** When the person last wrote in it or in its side chat, on any device. */
  lastWrittenAt?: string;
  /** When the last run ended or failed, until the person sees it on any device. */
  unreadAt?: string;
  isRunning?: boolean;
  /** Live background work (agents/bash/workflows) — derived per response, never persisted. */
  backgroundActivity?: BackgroundActivity;
  worktreeMissing?: boolean;
  /**
   * Derived per response over the chat's effective working directory
   * (`worktreePath ?? boundProjectPath ?? project.path`); generalizes `worktreeMissing`, never persisted.
   */
  directoryMissing?: boolean;
  /** The absent directory. Set only when `directoryMissing` is true. */
  missingDirectoryPath?: string;
  /** `inputFolders` absent on this worker, derived per response; a send is refused while any is missing. */
  missingInputFolders?: string[];
  /** True when the CLI's transcript file for this session was deleted from disk (persisted flag). */
  transcriptMissing?: boolean;
  todos?: TodoItem[];
  pinned?: boolean;
  effort?: EffortLevel | null;
  fast?: boolean | null;
  ultracode?: boolean | null;
  adaptiveThinking?: boolean | null;
  /** PRs detected in the session's tool_results (created via `gh pr create` or merely mentioned). */
  detectedPrs?: DetectedPr[];
  /** User-source tags applied to this chat. Synthetic chips (has-pr, has-worktree) are NOT included. */
  tags?: string[];
  /** Set when an automation run's `ask_agent` step created this chat; hides it from the default sessions list. */
  automationRunId?: string | null;
  /**
   * Fixed at creation. A temporary chat is left out of default listings,
   * refuses pin/tag/archive/unarchive, and is removed only by an explicit
   * discard or by removing its project. Always serialized.
   */
  temporary: boolean;
  /** Derived as `projectId === NO_PROJECT_ID` on the daemon; never a stored field. Always serialized. */
  noProject: boolean;
  /**
   * ISO time of the chat's latest vendor-context loss (its stored provider
   * session was started with no persistence and can no longer be resumed).
   * Drives the "earlier context was not preserved" notice.
   */
  contextLostAt?: string | null;
  /**
   * The chat this one was forked from, or `null` for a chat with no parent
   * (todo #343). Deliberately generic — never fork-specific in name or
   * semantics, since side chats (#344) reuse it as "temporary and has a
   * parent". Survives archive/unarchive; never cascades from the parent.
   */
  parentChatId?: string | null;
  /** The task this session was started for. Several sessions may share one. */
  taskKey?: TaskKey;
  /** When its first message went in, which moved the open private task of `taskKey` to In progress. */
  taskStartedAt?: string;
  /**
   * The id of this chat's side chat (todo #344), derived on every DB read by a
   * correlated subquery — never stored. Absent when the chat has none.
   */
  sideChatId?: string | null;
  /**
   * True when this chat's side chat has a pending permission, question or
   * credential request. Set only when `sideChatId` is present. `displayStatus`/`isRunning` stay this
   * chat's own — this field alone carries the side chat's waiting state onto
   * the parent's badge (todo #344).
   */
  sideChatWaiting?: boolean;
  /** True while this chat's side chat, an agent it delegated to or its background work runs. */
  sideChatRunning?: boolean;
  /** The side chat's own `updatedAt`. Absent without one, and from a daemon too old to say. */
  sideChatUpdatedAt?: string;
  /** The side chat's own `unreadAt`. */
  sideChatUnreadAt?: string;
  /** Where the chat went, once this original takes no more input. Absent when it didn't move. */
  moved?: MovedTo;
  /**
   * The chat whose agent created this one through the orchestration MCP
   * server (`chat_launch` or `delegate_task`). Stored; absent for a chat the
   * user started.
   */
  createdByChatId?: string;
  /**
   * Set on a chat a project bot answers a consult in: the chat that asked,
   * while it is still there in the same project. Derived on every read.
   */
  askedByChatId?: string;
  /** Set on a delegated child: the task it runs. Derived on every read. */
  delegation?: ChatDelegation;
  /**
   * Set on a chat with unfinished delegated tasks: whether any of those
   * children, or any unfinished task below them, waits on a permission,
   * question or credential request. Same pattern as `sideChatWaiting` — this chat's own
   * `displayStatus` is unaffected.
   */
  delegatedWaiting?: boolean;
  /**
   * The user has something to decide in this chat: a handoff its coordinator
   * proposed, or a move its agent suggested. Absent when nothing waits.
   */
  decisionWaiting?: boolean;
  /**
   * What a Computer Use panel for this chat asks on the Mac's screen. No client can answer it.
   * Absent when nothing waits.
   */
  computerWaiting?: ComputerQuestion;
  /** Messages Mainframe holds for this chat until it is idle, oldest first. Absent when none. */
  agentOutbox?: AgentOutboxEntry[];
}

/**
 * Body of `POST /api/chats/{id}/fork`. Omitted or `null` `fromMessageId`
 * forks the whole chat (todo #343). An id forks immediately before that sent
 * user message: the fork holds everything the parent showed before it.
 */
export interface ForkChatRequest {
  fromMessageId?: string | null;
}

/** `path`: one registered directory. `named`: linked folders plus a managed working directory. */
export type ProjectKind = 'path' | 'named';

export interface Project {
  id: string;
  name: string;
  /** Where sessions run. A named project's first linked folder, else its managed directory. */
  path: string;
  /** Always sent by the daemon. */
  kind?: ProjectKind;
  createdAt: string;
  lastOpenedAt: string;
  parentProjectId?: string | null;
  /** Derived on read by stat-ing `path`; never persisted, absent on responses that do not derive it. */
  available?: boolean;
  /** Whether `path` is the top level of a Git checkout. Derived like `available`. */
  git?: boolean;
  /** When the person pinned it. Absent on one that isn't pinned. */
  pinnedAt?: string;
  /** The person keeps it out of the project lists. */
  hidden?: boolean;
}

export interface ChatMessage {
  id: string;
  chatId: string;
  type: 'user' | 'assistant' | 'tool_use' | 'tool_result' | 'permission' | 'system' | 'error';
  content: MessageContent[];
  timestamp: string;
  metadata?: Record<string, unknown>;
}

/**
 * `parentToolUseId` is set on a content block to indicate it originated from a
 * subagent stream event (CLI emits with `parent_tool_use_id`). The display
 * pipeline groups these blocks under the parent's Agent/Task `tool_use` as
 * `_TaskGroup` children. The field is on every variant — including `image`,
 * `permission_request`, `error` — so the event handlers can spread the tag
 * uniformly (`{...block, parentToolUseId}`) without per-variant filtering.
 * The pipeline only renders the variants that have a Task-card child kind:
 * `text`, `thinking`, `tool_use`, `tool_result`, `skill_loaded`. Other
 * variants carrying the field are tolerated and rendered at root as usual.
 */
export type MessageContent =
  | LeafContent
  | {
      type: 'tool_use';
      timing?: ToolCallTiming;
      id: string;
      name: string;
      input: Record<string, unknown>;
      commandExecution?: CommandExecutionMetadata;
      parentToolUseId?: string;
    }
  | {
      type: 'tool_result';
      toolUseId: string;
      content: string;
      isError: boolean;
      interrupted?: boolean;
      structuredPatch?: DiffHunk[];
      originalFile?: string;
      modifiedFile?: string;
      images?: ToolResultImage[];
      parentToolUseId?: string;
    }
  | { type: 'permission_request'; request: ControlRequest; parentToolUseId?: string }
  | { type: 'error'; message: string; parentToolUseId?: string }
  | { type: 'compaction'; parentToolUseId?: string; compaction?: import('./compaction.js').CompactionMetadata }
  | { type: 'provider_switch'; marker: ProviderSwitchMarker };

export type ToolResultMessageContent = Extract<MessageContent, { type: 'tool_result' }>;

export type { DiffHunk, ToolResultImage } from './tool-result.js';
export type { QueueCancelReason, QueueCancelResponse, QueuedMessageRef, QueuedMessageStatus } from './chat-queue.js';
