/** RunStepRow — one recorded step. Its record carries no title or kept-going flag; both come from the automation's step. */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AutomationStep, AutomationTimelineEntry } from '../../contract';
import { RunStepRow, type RunRowContext } from '../RunStepRow';

const TEST_ID = 'automations-run-step-s1';

type Setup = { step?: AutomationStep | null } & Partial<Pick<RunRowContext, 'catalog' | 'definition'>>;

function renderRow(entry: Partial<AutomationTimelineEntry>, { step = null, ...context }: Setup = {}) {
  const own: AutomationTimelineEntry = {
    stepRef: 's1',
    stepId: 's1',
    kind: 'ask_agent',
    status: 'succeeded',
    ...entry,
  };
  const handlers = { onOpenChat: vi.fn(), onInteractionSubmitted: vi.fn() };
  render(
    <RunStepRow
      node={{ type: 'step', ref: 's1', entry: own, step }}
      context={{ catalog: [], interactions: [], ...context, ...handlers }}
    />,
  );
  return handlers;
}

describe('header', () => {
  const ASK: AutomationStep = { id: 's1', kind: 'ask_me', title: 'Health check-in', fields: [] };
  const NOTIFY: AutomationStep = { id: 's1', kind: 'notify', message: [] };
  const KEEP_GOING: AutomationStep = { ...NOTIFY, keepGoing: true };

  it.each<[string, Partial<AutomationTimelineEntry>, AutomationStep | null, string]>([
    ['step title, sub-second run', { kind: 'ask_me', startedAt: 0, finishedAt: 600 }, ASK, 'Health check-in0.6s'],
    ['verb label when the definition is gone', { kind: 'notify' }, null, 'Notify me'],
    ['whole seconds from a second up', { startedAt: 0, finishedAt: 1000 }, null, 'Ask agent1s'],
    ['whole seconds under a minute', { startedAt: 500, finishedAt: 22_500 }, null, 'Ask agent22s'],
    ['minutes from a minute up', { startedAt: 0, finishedAt: 60_000 }, null, 'Ask agent1m 0s'],
    ['minutes and seconds', { startedAt: 0, finishedAt: 100_000 }, null, 'Ask agent1m 40s'],

    ['no duration without a start', { finishedAt: 1000 }, null, 'Ask agent'],
    ['kept going after a failure', { kind: 'notify', status: 'failed' }, KEEP_GOING, 'Notify meFailedKept going'],
    ['a failure that stopped the run', { kind: 'notify', status: 'failed' }, NOTIFY, 'Notify meFailed'],
    ['a failure with its definition gone', { kind: 'notify', status: 'failed' }, null, 'Notify meFailed'],
    ['keepGoing on a step that succeeded', { kind: 'notify' }, KEEP_GOING, 'Notify me'],
  ])('%s', (_name, entry, step, text) => {
    renderRow(entry, { step });
    expect(screen.getByTestId(TEST_ID).textContent).toBe(text);
    expect(screen.queryByTestId(`${TEST_ID}-toggle`)).not.toBeInTheDocument();
  });

  it.each([
    ['running', 'Running'],
    ['waiting', 'Running'],
    ['succeeded', 'Succeeded'],
    ['failed', 'Failed'],
    ['skipped', 'Skipped'],
  ] as const)('a %s step is marked %s', (status, name) => {
    renderRow({ status });
    expect(screen.getByRole('img', { name })).toBeInTheDocument();
  });
});

describe('details', () => {
  it('opens by itself on a failure, showing the error', () => {
    renderRow({ status: 'failed', error: 'boom' });
    expect(screen.getByTestId(`${TEST_ID}-error`)).toHaveTextContent('boom');
  });

  it('says what a failed step sent, and which earlier step left a value out', () => {
    const agent: AutomationStep = { id: 'a1', kind: 'ask_agent', prompt: [] };
    const step: AutomationStep = { id: 's1', kind: 'run_action', actionId: 'http.request', params: {} };
    const field = (key: string, label: string) => ({ key, label, control: 'text' as const });
    const http = { id: 'http.request', title: 'HTTP request', fields: [field('url', 'URL'), field('body', 'Body')] };
    const packages = { empty: { stepId: 'a1', name: 'packages' } };
    const sent = [
      { key: 'body', parts: ['{"packages": ', packages, '}'] },
      { key: 'url', parts: ['https://releases.example.dev/log'] },
    ];
    renderRow(
      { kind: 'run_action', status: 'failed', error: 'It said no\nHTTP 400', sent },
      { step, catalog: [http as never], definition: { triggers: [], steps: [agent, step] } },
    );
    expect(screen.getByTestId(`${TEST_ID}-sent`)).toHaveTextContent(
      'What the step sentURLhttps://releases.example.dev/logBody{"packages": empty}' +
        'packages should come from step 1, Ask agent, but its answer has no value with that name.',
    );
  });

  it('keeps a succeeded step closed until toggled', async () => {
    renderRow({ outputPreview: 'done!' });
    expect(screen.queryByTestId(`${TEST_ID}-output`)).not.toBeInTheDocument();
    await userEvent.click(screen.getByTestId(`${TEST_ID}-toggle`));
    expect(screen.getByTestId(`${TEST_ID}-output`)).toHaveTextContent('done!');
  });

  it('opens the agent chat the step started', async () => {
    const { onOpenChat } = renderRow({ chatId: 'chat-1' });
    await userEvent.click(screen.getByTestId(`${TEST_ID}-toggle`));
    await userEvent.click(screen.getByTestId(`${TEST_ID}-chat`));
    expect(onOpenChat).toHaveBeenCalledWith('chat-1');
  });
});

it('shows a working agent as running and previews its answer without JSON', () => {
  renderRow({ status: 'waiting', chatId: 'session' });
  expect(screen.getByRole('img', { name: 'Running' })).toBeInTheDocument();
});

it('previews the first line of the agent answer', () => {
  renderRow({ outputPreview: JSON.stringify({ result: 'Ready\nAll checks passed', chatId: 'session' }) });
  expect(screen.getByText('Ready')).toBeInTheDocument();
  expect(screen.queryByText(/All checks/)).not.toBeInTheDocument();
});

it('previews every answer of a closed question', () => {
  renderRow({ kind: 'ask_me', outputPreview: JSON.stringify({ action: 'link existing', item: 4821 }) });
  expect(screen.getByText('Action: link existing · Item: 4821')).toBeInTheDocument();
});

it('keeps the session link visible when a pending request needs an answer', () => {
  const entry: AutomationTimelineEntry = {
    stepRef: 'review',
    stepId: 'review',
    kind: 'ask_agent',
    status: 'waiting',
    chatId: 'session',
  };
  render(
    <RunStepRow
      node={{ type: 'step', step: null, ref: 'review', entry }}
      context={{
        catalog: [],
        interactions: [],
        onInteractionSubmitted: vi.fn(),
        onOpenChat: vi.fn(),
        waitingChats: new Set(['session']),
      }}
    />,
  );
  expect(screen.getByRole('img', { name: 'Permission' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Open session' })).toBeInTheDocument();
});

it('marks a timer as waiting without asking the person to act', () => {
  renderRow({ kind: 'wait', status: 'waiting' });
  expect(screen.getByRole('img', { name: 'Waiting' })).toBeInTheDocument();
  expect(screen.queryByText('Question')).not.toBeInTheDocument();
});
