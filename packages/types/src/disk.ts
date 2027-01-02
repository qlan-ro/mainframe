/** `GET /api/worktrees/space`: the worktrees of every project on the worker, largest first. */
export interface WorktreeSpaceReport {
  /** The folders are being read. `worktrees` holds the last answer meanwhile. */
  measuring: boolean;
  /** `null` until the first reading is done. */
  worktrees: WorktreeSpace[] | null;
}

export interface WorktreeSpace {
  path: string;
  /** Its newest session's title, else its folder's name. */
  title: string;
  /** What deleting it gives back. */
  bytes: number;
  /** Why it can't go. `null` when all its work is on a branch and nobody used it this week. */
  stays: { reason: string; usedThisWeek: boolean } | null;
}

/** `GET /api/older-stores`: a file of an older version, changed after its content was imported. */
export interface OlderStore {
  holds: 'tasks' | 'automations';
  path: string;
}

/** `GET /api/disk`. */
export interface DiskSpace {
  freeBytes: number;
}

/** `GET /api/settings/claude-chats`: Claude's own rule for its chats on this worker. */
export interface ClaudeChats {
  /** Days after its last use until Claude deletes a chat. `CLAUDE_CHATS_ALWAYS` stands for never. */
  keepDays: number;
  /** What the chats take, when asked for and readable. */
  bytes: number | null;
}

export const CLAUDE_CHATS_ALWAYS = 36_500;
