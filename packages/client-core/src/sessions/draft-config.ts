import type { EffortLevel, PermissionMode, TaskKey } from '@qlan-ro/mainframe-types';

export interface DraftCfg {
  taskKey?: TaskKey;
  /** Names the start of this session, so a retry finds the chat that was made. */
  requestId?: string;
  /** null means "No project" — an explicit, equally-valid choice (todo #346). */
  projectId: string | null;
  adapterId: string;
  /**
   * Initialization resolves model, permission, plan, effort, and feature values
   * explicitly. They remain optional for partial patches and legacy/retry state.
   */
  model?: string;
  cliModel?: string;
  permissionMode?: PermissionMode;
  planMode?: boolean;
  effort?: EffortLevel | null;
  fast?: boolean | null;
  ultracode?: boolean | null;
  adaptiveThinking?: boolean | null;
  worktreePath?: string;
  branchName?: string;
  /** Selected linked folder of a named project; defaults to the project's first folder when unset. */
  boundProjectPath?: string;
  /** Further linked folders picked on this worker beside `boundProjectPath`; none unless picked. */
  inputFolders?: string[];
  /**
   * A "New" worktree chosen pre-send. It cannot be created yet (enable-worktree
   * is chat-scoped and no daemon chat exists), so the coordinator runs
   * enable-worktree right after `session/new` on first send.
   */
  pendingWorktree?: { baseBranch: string; branchName: string };
  /** What the form of the new worktree showed; without it, the worktree gets what is kept for the project. */
  worktreeContents?: {
    projectId: string;
    folder?: string;
    files: string[];
    copy: boolean;
    commands: string[];
    run: boolean;
  };
  /**
   * Create-time only — toggled in the composer before the first send. Sent as
   * `temporary: true` on `session/new`; there is no live path once the chat
   * exists (todo #346).
   */
  temporary?: boolean;
}

/** The folder a session was pointed at; undefined leaves it in its project's first one. */
export function pickedFolder({
  worktreePath,
  boundProjectPath,
}: Pick<DraftCfg, 'worktreePath' | 'boundProjectPath'>): string | undefined {
  return worktreePath ?? boundProjectPath;
}
