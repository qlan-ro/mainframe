import type { Chat, MovedTo, RunningServer } from '@qlan-ro/mainframe-types';

export interface SessionCustom {
  waitingReason?: Chat['waitingReason'];
  waitingText?: Chat['waitingText'];
  failedAt?: Chat['failedAt'];
  failureReason?: Chat['failureReason'];
  stoppedBy?: Chat['stoppedBy'];
  taskKey?: Chat['taskKey'];
  projectId: string;
  adapterId: string;
  model?: string;
  /** The agent CLI's own session id (Claude/Codex `--resume` id), if the session has started. */
  vendorSessionId?: string;
  tags: string[];
  pinned: boolean;
  status: Chat['status'];
  /** Always present — defaults to 'idle'. NonNullable<Chat['displayStatus']>. */
  displayStatus: NonNullable<Chat['displayStatus']>;
  /** True only when displayStatus === 'waiting'. List-level pending badge (D8). */
  hasPending: boolean;
  detectedPrs: NonNullable<Chat['detectedPrs']>;
  worktreePath?: string;
  /** The folder of a chat without a project. */
  scratchPath?: string;
  boundProjectPath?: string;
  worktreeMissing: boolean;
  /** True when the CLI's transcript file for this session was deleted from disk. */
  transcriptMissing: boolean;
  /** Worktree branch — read by the shell MainToolbar identity (additive). */
  branchName?: string;
  baseBranch?: string;
  /**
   * Fixed at creation. Excluded from default listings; never pinned, tagged
   * or archived. The sidebar's temporary glyph and any "include temporary"
   * view key off this — never an adapter id (todo #346).
   */
  temporary: boolean;
  /**
   * True when the chat has no real project (the daemon's hidden scratch
   * project). Consumers say "No project" instead of a project name or
   * `ProjectAvatar`, and grouping lifts these chats into a trailing "No
   * project" section rather than a per-project or ghost section (todo #346).
   */
  noProject: boolean;
  createdAt?: number;
  /** When it was brought in from the terminal; absent for one started here. */
  importedAt?: Chat['importedAt'];
  lastWrittenAt?: number;
  /** The daemon's mark for a run that ended unseen. It goes away once any device has shown it. */
  unreadAt?: string;
  /** The same for the side chat, which has no row. */
  sideChatUnreadAt?: string;
  updatedAt: number;
  /** The chat this one was forked from, or absent/null for a chat with no parent (todo #343). */
  parentChatId?: string | null;
  /**
   * True when the chat's effective working directory (worktree or project
   * path) is gone from disk. Optional so existing fixtures built outside
   * `chatToThreadCustom` keep compiling; `chatToThreadCustom` always sets it,
   * defaulting to `false`. Read via `?? false`.
   */
  directoryMissing?: boolean;
  /**
   * The main turn only — NOT `displayStatus === 'working'`, which live
   * background tasks also set. Same optionality note as `directoryMissing`.
   */
  isRunning?: boolean;
  /**
   * The id of this chat's side chat (todo #344), or absent/null for none.
   * Never a session in its own right — the UI learns which side chat a parent
   * has from this field, projected straight off the REST list/fetch.
   */
  sideChatId?: string | null;
  /**
   * True when this chat's side chat has a pending permission or question.
   * `hasPending` above stays this chat's OWN value (fork-availability reads
   * it), so the row's status ORs this in separately (see `sessionStatus`).
   */
  sideChatWaiting?: boolean;
  /** The side chat, an agent it delegated to or its background work runs. */
  sideChatRunning?: boolean;
  sideChatUpdatedAt?: Chat['sideChatUpdatedAt'];
  lastAnswer?: string;
  /** What came out of the last run, in one sentence. */
  outcome?: string;
  /** Servers its agent left running. */
  servers?: RunningServer[];
  /** Where the chat went; this original is read-only. */
  moved?: MovedTo;
  /** The chat whose agent created this one (orchestration MCP server); absent for the user's own. */
  createdByChatId?: string;
  /** Set on a chat a bot answers a question in: the chat that asked. */
  askedByChatId?: string;
  /** Set on a delegated child (a task chat): its task. Task chats have no sidebar row and never count as forks. */
  delegation?: Chat['delegation'];
  hiddenAutomationChat?: boolean;
  /** A task chat anywhere below this chat, or a bot it asked, waits on a gate — ORed into the badge like `sideChatWaiting`. */
  delegatedWaiting?: boolean;
  /** A handoff or a move waits for the person's answer in this chat. */
  decisionWaiting?: boolean;
  /** What the Computer Use helper asks for this chat; the answer is given there, not in Mainframe. */
  computerWaiting?: Chat['computerWaiting'];
  /** Messages the daemon holds for this chat until its turn ends. */
  agentOutbox?: NonNullable<Chat['agentOutbox']>;
}

export interface SessionItem {
  id: string;
  remoteId?: string;
  title?: string;
  /** 'regular' for all non-archived chats; 'archived' for archived ones. */
  status: 'regular' | 'archived';
  custom: SessionCustom;
}
