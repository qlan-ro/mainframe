/**
 * Ported from `packages/core-rs/crates/mainframe-types/src/claude_workflow.rs`.
 *
 * Wire types for a Claude CLI workflow run (`/workflows` scripts), assembled from
 * `task_progress`/`task_updated` system events and the on-disk `wf_<runId>.json` record. Prefixed
 * `ClaudeWorkflow` to stay distinct from the unrelated Automations `Workflow*` types.
 */

export type ClaudeWorkflowRunStatus = 'running' | 'completed' | 'failed' | 'stopped' | 'paused' | 'unavailable';

export type ClaudeWorkflowAgentState = 'start' | 'progress' | 'done' | 'error' | 'unknown';

export type ClaudeWorkflowRunSource = 'launch' | 'snapshot' | 'record';

export interface ClaudeWorkflowPhase {
  index: number;
  title: string;
  kind?: string;
}

export interface ClaudeWorkflowAgent {
  agentId: string;
  index: number;
  phaseIndex: number;
  label: string;
  state: ClaudeWorkflowAgentState;
  model?: string;
  attempt?: number;
  tokens: number;
  toolCalls: number;
  durationMs: number;
  error?: string;
  resultPreview?: string;
  /** The CLI's preview of what the agent was asked; the full prompt is the first record of its transcript. */
  promptPreview?: string;
  lastToolName?: string;
  lastToolSummary?: string;
  /** ms epoch. */
  lastProgressAt?: number;
}

export interface ClaudeWorkflowRun {
  /** Canonical key (A1) — the CLI's `task_progress`/`task_updated` `task_id`. */
  taskId: string;
  runId?: string;
  workflowName?: string;
  status: ClaudeWorkflowRunStatus;
  source: ClaudeWorkflowRunSource;
  totalTokens: number;
  durationMs: number;
  /** `usage.durationMs` of the last accepted snapshot. */
  structureRevision?: number;
  /** ms epoch the run went terminal. */
  terminalAt?: number;
  phases: ClaudeWorkflowPhase[];
  agents: ClaudeWorkflowAgent[];
}

/**
 * What the CLI saved for one workflow agent beside the run record, under
 * `<session>/subagents/workflows/<runId>/`: `saved` (its transcript is there),
 * `agentFileMissing` (the run's directory is, its transcript isn't),
 * `runFilesMissing` (the run has no directory).
 */
export type ClaudeWorkflowAgentFilesState = 'saved' | 'agentFileMissing' | 'runFilesMissing';

/** A workflow agent's saved facts, read on demand for its Agent tab. */
export interface ClaudeWorkflowAgentFiles {
  files: ClaudeWorkflowAgentFilesState;
  /** The first record of the agent's transcript, when it is the prompt. */
  prompt?: string;
  /** The run's journal recorded the agent's start. */
  started: boolean;
  /** The journal's result: text, or the structured value the workflow asked for. Absent until it finishes, and after a crash. */
  result?: unknown;
}
