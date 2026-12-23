/**
 * RunTrace — a run's step timeline with its Cancel / Run again actions. Resolves everything off
 * the `runId` prop through the store. A single row's own rendering is `RunStepRow.test.tsx`.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AutomationRunSummary, AutomationSummary, AutomationTimelineEntry } from '../../contract';
import type { AutomationsGateway } from '../../data/gateway';
import { createFakeGateway } from '../../data/__tests__/fake-gateway';
import { useAutomationsNav } from '../../data/use-automations-nav';
import { useAutomationsStore } from '../../data/use-automations-store';
import { EMPTY_LIBRARY } from '../../data/library-cache';
import { RunTrace } from '../RunTrace';

vi.mock('@/lib/session-nav', () => ({ openSessionById: vi.fn() }));

const AUTOMATION: AutomationSummary = {
  id: 'auto-1',
  name: 'PR sweep',
  scope: 'project',
  projectId: 'proj-1',
  enabled: true,
  definition: {
    triggers: [],
    steps: [
      { id: 'list-prs', kind: 'run_action', actionId: 'github.list_prs', params: {} },
      {
        id: 'repeat-prs',
        kind: 'repeat',
        items: { stepId: 'list-prs', output: 'prs' },
        steps: [
          { id: 'review', kind: 'ask_agent', prompt: [] },
          { id: 'comment', kind: 'notify', message: [] },
        ],
      },
    ],
  },
  createdAt: 1,
  updatedAt: 1,
};

function run(overrides: Partial<AutomationRunSummary> = {}): AutomationRunSummary {
  return {
    id: 'run-1',
    automationId: 'auto-1',
    status: 'succeeded',
    trigger: { kind: 'manual' },
    startedAt: 1000,
    finishedAt: 6000,
    error: null,
    ...overrides,
  };
}

function entry(stepRef: string, overrides: Partial<AutomationTimelineEntry> = {}): AutomationTimelineEntry {
  return { stepRef, stepId: stepRef.split('#')[0]!, kind: 'ask_agent', status: 'succeeded', ...overrides };
}

function seed(runs: AutomationRunSummary[], gateway: Partial<AutomationsGateway> = {}) {
  useAutomationsStore.setState({
    libraries: { all: { ...EMPTY_LIBRARY, definitions: [AUTOMATION], runs } },
    gateway: createFakeGateway(gateway),
  });
}

beforeEach(() => {
  useAutomationsNav.setState({ detailsAutomationId: null, selectedRunId: null, editorTarget: null });
  useAutomationsStore.setState({ libraries: {}, interactions: [], catalog: [] });
});

it.each(['running', 'waiting'] as const)('a %s run can be cancelled, which refreshes its status', async (status) => {
  const cancelRun = vi.fn(async () => {});
  seed([run({ status, finishedAt: null })], { cancelRun, getRun: async () => run({ status: 'cancelled' }) });
  render(<RunTrace runId="run-1" />);

  await userEvent.click(screen.getByTestId('automations-run-cancel'));

  expect(cancelRun).toHaveBeenCalledWith('run-1');
  await waitFor(() => expect(screen.queryByTestId('automations-run-cancel')).not.toBeInTheDocument());
});

it('a finished run offers no Cancel, and Run again starts a fresh run and selects it', async () => {
  const startRun = vi.fn(async () => run({ id: 'run-2', status: 'running', finishedAt: null }));
  const getRunTimeline = async () => [entry('list-prs', { kind: 'run_action', outputPreview: '2 PRs' })];
  seed([run()], { startRun, getRunTimeline });
  render(<RunTrace runId="run-1" forceOpenDefault />);

  // forceOpenDefault (the automation's most recent run) opens even a succeeded step.
  expect(await screen.findByTestId('automations-run-step-list-prs-output')).toHaveTextContent('2 PRs');
  expect(screen.queryByTestId('automations-run-cancel')).not.toBeInTheDocument();

  await userEvent.click(screen.getByTestId('automations-run-again'));
  expect(startRun).toHaveBeenCalledWith('auto-1');
  await waitFor(() => expect(useAutomationsNav.getState().selectedRunId).toBe('run-2'));
});

it('refetches the timeline when a live update patches the open run', async () => {
  const getRunTimeline = vi.fn<AutomationsGateway['getRunTimeline']>().mockResolvedValueOnce([]);
  getRunTimeline.mockResolvedValue([entry('list-prs', { kind: 'run_action' })]);
  seed([run({ status: 'running', finishedAt: null })], { getRunTimeline });
  render(<RunTrace runId="run-1" />);
  await waitFor(() => expect(getRunTimeline).toHaveBeenCalledExactlyOnceWith('run-1'));
  expect(await screen.findByText('No steps have run yet.')).toBeInTheDocument();

  useAutomationsStore.getState().patchRun(run({ status: 'running', finishedAt: null }));

  expect(await screen.findByTestId('automations-run-step-list-prs')).toBeInTheDocument();
  expect(getRunTimeline).toHaveBeenCalledTimes(2);
});

it('says so when the run id is unknown', () => {
  seed([]);
  render(<RunTrace runId="missing-run" />);
  expect(screen.getByTestId('automations-run-not-found')).toBeInTheDocument();
});

it('says it is loading until the first answer, then offers Retry in place of the empty text when that fails', async () => {
  const getRunTimeline = vi.fn<AutomationsGateway['getRunTimeline']>().mockRejectedValueOnce(new Error('Timed out'));
  getRunTimeline.mockResolvedValue([entry('list-prs', { kind: 'run_action' })]);
  seed([run()], { getRunTimeline });
  render(<RunTrace runId="run-1" />);
  expect(screen.getByRole('status')).toHaveTextContent('Loading this run…');

  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load this run.Timed out');
  expect(screen.queryByText('No steps have run yet.')).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByTestId('automations-run-step-list-prs')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it("never shows one run's steps under another, even when the first answer comes last", async () => {
  const answers: Record<string, (entries: AutomationTimelineEntry[]) => void> = {};
  const getRunTimeline = (runId: string) =>
    new Promise<AutomationTimelineEntry[]>((resolve) => {
      answers[runId] = resolve;
    });
  seed([run(), run({ id: 'run-2' })], { getRunTimeline });
  const { rerender } = render(<RunTrace runId="run-1" />);
  rerender(<RunTrace runId="run-2" />);
  await act(async () => answers['run-2']!([entry('repeat-prs')]));
  await act(async () => answers['run-1']!([entry('list-prs')]));
  expect(screen.queryByTestId('automations-run-step-list-prs')).not.toBeInTheDocument();
  expect(screen.getByTestId('automations-run-step-repeat-prs')).toBeInTheDocument();
});
