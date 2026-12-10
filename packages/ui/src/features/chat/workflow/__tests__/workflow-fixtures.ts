import type { ClaudeWorkflowPhase, ClaudeWorkflowRun } from '@qlan-ro/mainframe-types';
import type { ViewAgent } from '../workflow-agent-view';

export const agent = (overrides: Partial<ViewAgent> = {}): ViewAgent => ({
  agentId: 'agent-1',
  index: 0,
  phaseIndex: 0,
  label: 'reviewer',
  state: 'done',
  tokens: 100,
  toolCalls: 2,
  durationMs: 5_000,
  ...overrides,
});

export const run = (overrides: Partial<ClaudeWorkflowRun> = {}): ClaudeWorkflowRun => ({
  taskId: 'task-1',
  runId: 'run_1',
  workflowName: 'deploy',
  status: 'running',
  source: 'snapshot',
  totalTokens: 0,
  durationMs: 0,
  phases: [],
  agents: [],
  ...overrides,
});

export const phases = (...titles: string[]): ClaudeWorkflowPhase[] => titles.map((title, index) => ({ index, title }));
