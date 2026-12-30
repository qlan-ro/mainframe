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

/** `GET /api/disk`. */
export interface DiskSpace {
  freeBytes: number;
}
