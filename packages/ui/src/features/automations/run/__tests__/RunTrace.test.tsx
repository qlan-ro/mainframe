import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiRequestError } from '@/lib/api/http';
import type { AutomationRunSummary, AutomationSummary, AutomationTimelineEntry } from '../../contract';
import type { AutomationsGateway } from '../../data/gateway';
import { createFakeGateway } from '../../data/__tests__/fake-gateway';
import { useAutomationsStore } from '../../data/use-automations-store';
import { EMPTY_LIBRARY } from '../../data/library-cache';
import { Stop } from '../../details/DetailsHeaderActions';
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
  useAutomationsStore.setState({ libraries: {}, interactions: [], waitingAgents: {}, catalog: [] });
});

it.each(['running', 'waiting'] as const)('a %s run can be cancelled, which refreshes its status', async (status) => {
  const cancelRun = vi.fn(async () => {});
  seed([run({ status, finishedAt: null })], { cancelRun, getRun: async () => run({ status: 'cancelled' }) });
  render(<Stop id="run-1" />);
  const stop = screen.getByRole('button', { name: 'Stop' });
  fireEvent.click(stop, { detail: 2 });
  expect(cancelRun).not.toHaveBeenCalled();
  await userEvent.click(stop);
  expect(cancelRun).toHaveBeenCalledWith('run-1');
  await waitFor(() => expect(useAutomationsStore.getState().libraries.all?.runs[0]?.status).toBe('cancelled'));
});

it('shows the plan and the current step while the agent works', async () => {
  const onProgress = vi.fn();
  seed([run({ status: 'waiting', finishedAt: null })], {
    getRunTimeline: async () => [entry('list-prs', { status: 'waiting' })],
  });
  render(<RunTrace runId="run-1" onProgress={onProgress} />);
  expect(await screen.findByRole('img', { name: 'Upcoming' })).toBeInTheDocument();
  await waitFor(() => expect(onProgress).toHaveBeenLastCalledWith({ runId: 'run-1', label: 'running · step 1 of 2' }));
});

it.each<[string, string, Partial<AutomationTimelineEntry>]>([
  ['the run itself asks', 'Question · step 1 of 2', { kind: 'ask_me' }],
  ['its agent asks for a permission', 'Permission · step 1 of 2', { chatId: 'chat-1' }],
])('says what it waits for when %s', async (_name, label, asking) => {
  const onProgress = vi.fn();
  seed([run({ status: 'waiting', finishedAt: null })], {
    getRunTimeline: async () => [entry('list-prs', { status: 'waiting', ...asking })],
  });
  useAutomationsStore.setState({ waitingAgents: { 'chat-1': 'run-1' } });
  render(<RunTrace runId="run-1" onProgress={onProgress} />);
  await waitFor(() => expect(onProgress).toHaveBeenLastCalledWith({ runId: 'run-1', label }));
});

it('names no step as never started once the automation was edited after the failure', async () => {
  seed([run({ status: 'failed' })], { getRunTimeline: async () => [entry('list-prs', { status: 'failed' })] });
  const { rerender } = render(<RunTrace runId="run-1" />);
  expect(await screen.findByRole('img', { name: 'Not started' })).toBeInTheDocument();
  act(() => useAutomationsStore.getState().patchDefinition({ ...AUTOMATION, updatedAt: 2000 }));
  rerender(<RunTrace runId="run-1" />);
  expect(screen.queryByRole('img', { name: 'Not started' })).not.toBeInTheDocument();
});

describe('a result the worker left out for its length', () => {
  const CUT = '[truncated — 40970 bytes]';
  const PRS = [...Array(12)].map((_, i) => ({ number: i + 1, title: `Change ${i + 1}`, body: 'x' }));
  const listed = entry('list-prs', { kind: 'run_action', outputPreview: CUT });
  const report = entry('review', { stepId: 'review', outputPreview: CUT });
  const openStep = async (ref: string) =>
    userEvent.click(await screen.findByTestId(`automations-run-step-${ref}-toggle`));

  it('shows it whole when asked, and keeps it over the next update of the run', async () => {
    const getStepOutput = vi.fn(async () => JSON.stringify({ result: PRS.map((pr) => pr.title) }));
    seed([run()], { getRunTimeline: async () => [report], getStepOutput });
    render(<RunTrace runId="run-1" />);
    expect(await screen.findByText('This result is 40 KB.')).toBeInTheDocument();
    expect(getStepOutput).not.toHaveBeenCalled();
    await openStep('review');
    await userEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(getStepOutput).toHaveBeenCalledExactlyOnceWith('run-1', 'review');
    expect(await screen.findByText('Change 12')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveFocus();
    act(() => useAutomationsStore.getState().patchRun(run()));
    await act(async () => {});
    expect(screen.getByText('Change 12')).toBeInTheDocument();
  });

  it('says plainly when it is too big to show, with nothing left to press', async () => {
    const refusal = 'This result is 1.1 MB. Results over 1 MB can’t be shown here.';
    const getStepOutput = async () => {
      throw new ApiRequestError(refusal, [], 413);
    };
    seed([run()], { getRunTimeline: async () => [report], getStepOutput });
    render(<RunTrace runId="run-1" />);
    await openStep('review');
    await userEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(await screen.findByRole('status')).toHaveTextContent(refusal);
    expect(screen.queryByRole('button', { name: /Show all|Try again/ })).not.toBeInTheDocument();
  });

  it('can be asked for again after it failed to load', async () => {
    const getStepOutput = vi.fn<AutomationsGateway['getStepOutput']>().mockRejectedValueOnce(new Error('Timed out'));
    getStepOutput.mockResolvedValue(JSON.stringify({ result: 'All good' }));
    seed([run()], { getRunTimeline: async () => [report], getStepOutput });
    render(<RunTrace runId="run-1" />);
    await openStep('review');
    await userEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(await screen.findByText('Couldn’t load this result · Timed out')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('All good')).toBeInTheDocument();
  });

  it('still names the passes that went through it', async () => {
    const getStepOutput = async () => JSON.stringify({ prs: PRS });
    const passes = [
      entry('review#0'),
      entry('comment#0', { kind: 'notify' }),
      entry('review#1', { status: 'waiting' }),
    ];
    seed([run({ status: 'waiting', finishedAt: null })], {
      getRunTimeline: async () => [listed, ...passes],
      getStepOutput,
    });
    render(<RunTrace runId="run-1" />);
    expect(await screen.findByText(/Pass 2 of 12/)).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Pass 2 · #2 Change 2' })).toBeInTheDocument();
  });
});

it('promises no next steps once the automation was edited during the run', async () => {
  const onProgress = vi.fn();
  seed([run({ status: 'waiting', finishedAt: null })], {
    getRunTimeline: async () => [entry('list-prs', { status: 'waiting' })],
  });
  useAutomationsStore.getState().patchDefinition({ ...AUTOMATION, updatedAt: 2000 });
  render(<RunTrace runId="run-1" onProgress={onProgress} />);
  expect(await screen.findByTestId('automations-run-step-list-prs')).toBeInTheDocument();
  expect(screen.queryByRole('img', { name: 'Upcoming' })).not.toBeInTheDocument();
  await waitFor(() => expect(onProgress).toHaveBeenLastCalledWith({ runId: 'run-1', label: 'running' }));
});

it('refetches the timeline when a live update patches the open run', async () => {
  const getRunTimeline = vi.fn<AutomationsGateway['getRunTimeline']>().mockResolvedValueOnce([]);
  getRunTimeline.mockResolvedValue([entry('list-prs', { kind: 'run_action' })]);
  seed([run({ status: 'running', finishedAt: null })], { getRunTimeline });
  render(<RunTrace runId="run-1" />);
  await waitFor(() => expect(getRunTimeline).toHaveBeenCalledExactlyOnceWith('run-1'));
  expect(await screen.findByTestId('automations-run-upcoming-list-prs')).toBeInTheDocument();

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

  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t load this run · Timed out');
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

it('labels passes with their items and folds completed passes until opened', async () => {
  const getRunTimeline = async () => [
    entry('list-prs', {
      kind: 'run_action',
      outputPreview: JSON.stringify({ prs: [{ number: 42, title: 'Fix login' }] }),
    }),
    entry('review#0', { outputPreview: 'Looks good' }),
    entry('comment#0', { kind: 'notify' }),
  ];
  seed([run()], { getRunTimeline });
  render(<RunTrace runId="run-1" />);
  await userEvent.click(await screen.findByRole('button', { name: /1 pass/ }));
  const pass = screen.getByRole('button', { name: /Pass 1 · #42 Fix login/ });
  expect(screen.queryByText('Looks good')).toBeNull();
  await userEvent.click(pass);
  expect(screen.getByText('Looks good')).toBeInTheDocument();
});

it('edits the failed step inside a pass with the recorded reason', async () => {
  const onEditStep = vi.fn();
  seed([run({ status: 'failed' })], {
    getRunTimeline: async () => [entry('review#0', { status: 'failed', error: 'No project' })],
  });
  render(<RunTrace runId="run-1" onEditStep={onEditStep} />);
  await userEvent.click(await screen.findByRole('button', { name: 'Edit this step' }));
  expect(onEditStep).toHaveBeenCalledWith('review', 'No project');
});

it('says when a late run started, when it was due and why it is late', async () => {
  const startedAt = new Date('2026-07-12T10:47').getTime();
  const late = { dueAt: new Date('2026-07-12T03:30').getTime(), reason: 'asleep' as const };
  seed([run({ startedAt, late })]);
  render(<RunTrace runId="run-1" />);
  const line = await screen.findByText(/^Started late, at 10:47/);
  expect(line).toHaveTextContent(/It was due at 0?3:30.*, but the Mac was asleep\./);
});
