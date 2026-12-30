/** The commands that run in a new worktree. The session's first message waits for them. */
export interface WorktreeSetup {
  /** The message waits in both: after a failure someone decides. */
  status: 'running' | 'failed';
  /** Milliseconds since the epoch. */
  startedAt: number;
  /** The end of what the commands printed, each after a `$ ` line of its own. */
  output: string;
  exitCode?: number;
}

/** What a new worktree of a project gets: the ignored files Git leaves out of it, and commands to run first. */
export interface WorktreeContents {
  files: { path: string; copied: boolean }[];
  commands: string[];
  /** The lock file `commands` was suggested for. */
  lockFile: string | null;
}
