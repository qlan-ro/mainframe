/** What a workflow agent's Agent tab says: W8's status rule and each partial or missing history. */
import { describe, expect, it } from 'vitest';
import type { ClaudeWorkflowAgent, ClaudeWorkflowAgentFiles, ClaudeWorkflowRun } from '@qlan-ro/mainframe-types';
import {
  NOTE_TEXT,
  agentHistory,
  agentPrompt,
  agentResult,
  withTaskEvidence,
  workflowAgentKind,
  workflowAgentStatus,
} from '../workflow-agent-view';

const agent = (patch: Partial<ClaudeWorkflowAgent> = {}): ClaudeWorkflowAgent => ({
  agentId: 'abc123',
  index: 0,
  phaseIndex: 0,
  label: 'reviewer',
  state: 'progress',
  tokens: 0,
  toolCalls: 3,
  durationMs: 1_000,
  ...patch,
});

const run = (patch: Partial<ClaudeWorkflowRun> = {}): ClaudeWorkflowRun => ({
  taskId: 'task-1',
  runId: 'wf_run-1',
  workflowName: 'review',
  status: 'running',
  source: 'snapshot',
  totalTokens: 0,
  durationMs: 0,
  phases: [],
  agents: [],
  ...patch,
});

const files = (patch: Partial<ClaudeWorkflowAgentFiles> = {}): ClaudeWorkflowAgentFiles => ({
  files: 'saved',
  started: true,
  ...patch,
});

describe('workflowAgentStatus (W8)', () => {
  it('says running only while the run runs and the agent is live', () => {
    expect(workflowAgentStatus(run(), agent())).toBe('running');
    expect(workflowAgentStatus(run(), agent({ state: 'start' }))).toBe('running');
    expect(workflowAgentStatus(run({ status: 'paused' }), agent())).toBeNull();
    expect(workflowAgentStatus(run({ status: 'completed' }), agent())).toBeNull();
  });

  it('never says done, and never stopped without proof', () => {
    expect(workflowAgentStatus(run({ status: 'completed' }), agent({ state: 'done' }))).toBeNull();
    expect(workflowAgentStatus(run(), agent({ state: 'done' }))).toBeNull();
    expect(workflowAgentStatus(run({ status: 'stopped' }), agent({ state: 'progress' }))).toBeNull();
    expect(workflowAgentStatus(run({ status: 'stopped' }), agent({ state: 'unknown' }))).toBeNull();
  });

  it('believes a running run only while the daemon holds its task', () => {
    const left = run({ source: 'record' });
    expect(workflowAgentStatus(withTaskEvidence(left, true), agent())).toBe('running');
    expect(withTaskEvidence(left, true)).toBe(left);
    expect(withTaskEvidence(left, false).status).toBe('stopped');
    expect(workflowAgentStatus(withTaskEvidence(left, false), agent())).toBeNull();
    const done = run({ status: 'completed' });
    expect(withTaskEvidence(done, false)).toBe(done);
  });

  it('says failed for an agent the CLI reported failed, live or not', () => {
    expect(workflowAgentStatus(run(), agent({ state: 'error' }))).toBe('failed');
    expect(workflowAgentStatus(run({ status: 'completed' }), agent({ state: 'error' }))).toBe('failed');
  });
});

describe('agentHistory: partial and missing history', () => {
  it('shows the steps of a saved transcript, live or finished', () => {
    expect(agentHistory(run(), agent(), files())).toEqual({ steps: true, note: null });
    const finished = files({ result: 'ok' });
    expect(agentHistory(run({ status: 'completed' }), agent({ state: 'done' }), finished)).toEqual({
      steps: true,
      note: null,
    });
  });

  it('waits while the run runs and the transcript is not there yet', () => {
    expect(agentHistory(run(), agent(), files({ files: 'agentFileMissing', started: false }))).toEqual({
      steps: false,
      note: 'waiting',
    });
    // A queued agent has no id yet.
    expect(agentHistory(run(), agent({ agentId: '' }), undefined)).toEqual({ steps: false, note: 'waiting' });
  });

  it('says when a finished run saved no transcript for this agent', () => {
    const view = agentHistory(
      run({ status: 'completed' }),
      agent({ state: 'done' }),
      files({ files: 'agentFileMissing', result: 'ok' }),
    );
    expect(view).toEqual({ steps: false, note: 'agentFileMissing' });
  });

  it('says when the run predates these files', () => {
    const view = agentHistory(
      run({ status: 'completed' }),
      agent({ state: 'done' }),
      files({ files: 'runFilesMissing' }),
    );
    expect(view).toEqual({ steps: false, note: 'runFilesMissing' });
  });

  it('says when the record is unavailable', () => {
    const noRunId = run({ status: 'completed', runId: undefined });
    expect(agentHistory(noRunId, agent({ state: 'done' }), undefined)).toEqual({
      steps: false,
      note: 'recordUnavailable',
    });
    const unreadable = run({ status: 'unavailable' });
    expect(agentHistory(unreadable, agent({ state: 'unknown' }), files({ files: 'runFilesMissing' }))).toEqual({
      steps: false,
      note: 'recordUnavailable',
    });
  });

  it('keeps the steps of an agent cut off mid-run and says it recorded no result', () => {
    const crashed = agentHistory(run({ status: 'stopped' }), agent({ state: 'progress' }), files());
    expect(crashed).toEqual({ steps: true, note: 'noResult' });
    // A failed agent says so through its error, not as a missing result.
    expect(agentHistory(run({ status: 'failed' }), agent({ state: 'error' }), files()).note).toBeNull();
  });

  it('says the run ended only once it is over: a paused run has not ended', () => {
    const paused = run({ status: 'paused' });
    expect(agentHistory(paused, agent({ state: 'progress' }), files())).toEqual({ steps: true, note: null });
    expect(agentHistory(paused, agent(), files({ files: 'agentFileMissing', started: false }))).toEqual({
      steps: false,
      note: 'waiting',
    });
  });

  it('waits on the agent itself, not on a run another agent keeps running', () => {
    const missing = files({ files: 'agentFileMissing', result: 'ok' });
    expect(agentHistory(run(), agent({ state: 'done' }), missing)).toEqual({ steps: false, note: 'agentFileMissing' });
    expect(agentHistory(run(), agent({ state: 'error' }), files({ files: 'agentFileMissing' })).note).toBe(
      'agentFileMissing',
    );
  });

  it('says nothing until the files are read', () => {
    expect(agentHistory(run(), agent(), undefined)).toEqual({ steps: false, note: null });
  });

  it('words every note plainly', () => {
    expect(NOTE_TEXT.runFilesMissing).toBe(
      'No agent transcripts were saved for this run. Runs from older Claude Code versions don’t have them.',
    );
    expect(NOTE_TEXT.noResult).toBe('The run ended before this agent finished. No result recorded.');
  });
});

describe('agentResult', () => {
  it('reads the journal’s text as Markdown and a structured value as JSON', () => {
    expect(agentResult(agent({ state: 'done' }), files({ result: '**Shipped**' }))).toEqual({
      text: '**Shipped**',
      verbatim: false,
      label: 'Result',
      preview: false,
    });
    expect(agentResult(agent({ state: 'done' }), files({ result: { verdict: 'ship' } }))?.text).toBe(
      '{\n  "verdict": "ship"\n}',
    );
  });

  it('falls back to the snapshot’s error, then its preview of a finished agent’s result', () => {
    expect(agentResult(agent({ state: 'error', error: 'Boom' }), files())).toMatchObject({
      text: 'Boom',
      label: 'Error',
    });
    expect(agentResult(agent({ state: 'done', resultPreview: 'Short' }), files({ files: 'agentFileMissing' }))).toEqual(
      { text: 'Short', verbatim: false, label: 'Result', preview: true },
    );
    // A live agent's preview is no result yet.
    expect(agentResult(agent({ resultPreview: 'Partial' }), files())).toBeNull();
  });
});

describe('agentPrompt and kind', () => {
  it('prefers the transcript’s prompt over the snapshot’s preview', () => {
    expect(agentPrompt(agent({ promptPreview: 'Preview' }), files({ prompt: 'Full prompt' }))).toBe('Full prompt');
    expect(agentPrompt(agent({ promptPreview: 'Preview' }), files({ files: 'agentFileMissing' }))).toBe('Preview');
  });

  it('names the workflow and the model', () => {
    expect(workflowAgentKind(run(), agent({ model: 'opus' }))).toBe('Workflow agent · review · opus');
  });
});
