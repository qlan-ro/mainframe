/**
 * What a Claude workflow agent's Agent tab says (R13, W8). Pure and React-free.
 *
 * The run snapshot says how far the agent got; its saved files (`ClaudeWorkflowAgentFiles`)
 * say what can be shown of its work. W8's status rule holds: the header says "running" only
 * while the run runs (with the daemon holding its task: `withTaskEvidence`) and the agent is
 * live, "failed" only for an agent the CLI reported failed,
 * and nothing else: there is no label for an agent that finished, and none says "stopped",
 * since a run the daemon swept on CLI exit reads stopped too.
 */
import type { ClaudeWorkflowAgent, ClaudeWorkflowAgentFiles, ClaudeWorkflowRun } from '@qlan-ro/mainframe-types';

export type WorkflowAgentStatus = 'running' | 'failed';

/** Why the tab shows no steps, or what it adds under them. */
export type WorkflowAgentNote =
  /** The run can still move and this agent has not finished; its transcript is not there yet. */
  | 'waiting'
  /** The run's directory holds no transcript for this agent. */
  | 'agentFileMissing'
  /** The run has no directory: older Claude Code versions did not save one. */
  | 'runFilesMissing'
  /** No run id, or a run whose record could not be read: there is nothing to find the files by. */
  | 'recordUnavailable'
  /** The run is over (not paused) and the agent never recorded a result: it stopped or crashed mid-run. */
  | 'noResult';

export const NOTE_TEXT: Record<WorkflowAgentNote, string> = {
  waiting: 'Waiting for this agent’s transcript…',
  agentFileMissing: 'This agent’s transcript wasn’t saved.',
  runFilesMissing:
    'No agent transcripts were saved for this run. Runs from older Claude Code versions don’t have them.',
  recordUnavailable: 'This run’s record is unavailable, so its agents’ transcripts can’t be found.',
  noResult: 'The run ended before this agent finished. No result recorded.',
};

export function isLiveAgent(agent: Pick<ClaudeWorkflowAgent, 'state'>): boolean {
  return agent.state === 'start' || agent.state === 'progress';
}

/** The run can still move this agent: only a running run. A paused one is frozen until it resumes. */
export function isRunLive(run: Pick<ClaudeWorkflowRun, 'status'>): boolean {
  return run.status === 'running';
}

/**
 * A run that says it runs is believed only while the daemon holds its task. A saved record
 * keeps the status it had when its CLI or the daemon died, so without the task the run is
 * over, however it ended: it reads as stopped, which no label names.
 */
export function withTaskEvidence(run: ClaudeWorkflowRun, taskHeld: boolean): ClaudeWorkflowRun {
  return run.status === 'running' && !taskHeld ? { ...run, status: 'stopped' } : run;
}

export function workflowAgentStatus(run: ClaudeWorkflowRun, agent: ClaudeWorkflowAgent): WorkflowAgentStatus | null {
  if (agent.state === 'error') return 'failed';
  return isRunLive(run) && isLiveAgent(agent) ? 'running' : null;
}

/** The agent's transcript can be asked for: the run has a valid-looking id and the agent has one. */
export function canReadFiles(run: ClaudeWorkflowRun, agent: ClaudeWorkflowAgent): boolean {
  return Boolean(run.runId && agent.agentId);
}

export interface AgentHistoryView {
  /** Steps come from the agent's own transcript. */
  steps: boolean;
  note: WorkflowAgentNote | null;
}

/** The run will not move again: it ended, or the daemon could not rebuild it. A paused run can resume. */
export function isRunOver(run: Pick<ClaudeWorkflowRun, 'status'>): boolean {
  return run.status !== 'running' && run.status !== 'paused';
}

/** The agent has not finished: queued, live, or of unknown state. */
function isUnfinished(agent: Pick<ClaudeWorkflowAgent, 'state'>): boolean {
  return agent.state !== 'done' && agent.state !== 'error';
}

/**
 * `files` is undefined until the daemon answers; a failed read is the caller's to show.
 * A run the daemon could not rebuild (`unavailable`) or one without ids finds no files.
 * "Waiting" rests on this agent's own state, and "ended" on a run that is over: another
 * agent keeping the run active says nothing about this one, and a paused run has not ended.
 */
export function agentHistory(
  run: ClaudeWorkflowRun,
  agent: ClaudeWorkflowAgent,
  files: ClaudeWorkflowAgentFiles | undefined,
): AgentHistoryView {
  const over = isRunOver(run);
  const waiting = !over && isUnfinished(agent);
  if (!canReadFiles(run, agent)) {
    return { steps: false, note: waiting ? 'waiting' : 'recordUnavailable' };
  }
  if (files === undefined) return { steps: false, note: null };
  if (files.files === 'saved') {
    const ended = over && isUnfinished(agent) && files.result === undefined;
    return { steps: true, note: ended ? 'noResult' : null };
  }
  if (waiting) return { steps: false, note: 'waiting' };
  if (run.status === 'unavailable' && files.files === 'runFilesMissing')
    return { steps: false, note: 'recordUnavailable' };
  return { steps: false, note: files.files };
}

export interface AgentResultView {
  text: string;
  /** Verbatim text, not Markdown: an error, or a structured value shown as JSON. */
  verbatim: boolean;
  label: 'Result' | 'Error';
  /** The CLI's preview stands in for a result that was not saved. */
  preview: boolean;
}

/** The journal's result first, then what the snapshot said: its error, or its preview of a result. */
export function agentResult(
  agent: ClaudeWorkflowAgent,
  files: ClaudeWorkflowAgentFiles | undefined,
): AgentResultView | null {
  const result = files?.result;
  if (typeof result === 'string' && result.trim() !== '') {
    return { text: result, verbatim: false, label: 'Result', preview: false };
  }
  if (result !== undefined && result !== null && typeof result !== 'string') {
    return { text: JSON.stringify(result, null, 2), verbatim: true, label: 'Result', preview: false };
  }
  if (agent.state === 'error' && agent.error)
    return { text: agent.error, verbatim: true, label: 'Error', preview: false };
  if (agent.state === 'done' && agent.resultPreview) {
    return { text: agent.resultPreview, verbatim: false, label: 'Result', preview: true };
  }
  return null;
}

/** The daemon's transcript prompt, else the snapshot's preview of it. */
export function agentPrompt(agent: ClaudeWorkflowAgent, files: ClaudeWorkflowAgentFiles | undefined): string {
  return (files?.prompt ?? agent.promptPreview ?? '').trim();
}

/** Changes whenever the agent did something new, so a live tab reads its files and steps again. */
export function agentProgressKey(run: ClaudeWorkflowRun, agent: ClaudeWorkflowAgent): string {
  return [run.status, run.runId ?? '', agent.agentId, agent.state, agent.toolCalls, agent.lastProgressAt ?? ''].join(
    ':',
  );
}

/** The kind line under the title: what it is, its workflow, its model. */
export function workflowAgentKind(run: ClaudeWorkflowRun, agent: ClaudeWorkflowAgent): string {
  return ['Workflow agent', run.workflowName, agent.model].filter(Boolean).join(' · ');
}
