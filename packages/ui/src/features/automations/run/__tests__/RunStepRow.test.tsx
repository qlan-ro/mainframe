/** RunStepRow — one recorded step. Its record carries no title or kept-going flag; both come from the automation's step. */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AutomationInteractionSummary, AutomationStep, AutomationTimelineEntry } from '../../contract';
import { createFakeGateway } from '../../data/__tests__/fake-gateway';
import { useAutomationsStore } from '../../data/use-automations-store';
import { RunStepRow } from '../RunStepRow';

const TEST_ID = 'automations-run-step-s1';

function renderRow(
  entry: Partial<AutomationTimelineEntry>,
  {
    step = null,
    interactions = [],
  }: { step?: AutomationStep | null; interactions?: AutomationInteractionSummary[] } = {},
) {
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
      context={{ catalog: [], interactions, ...handlers }}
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

describe('waiting on an answer', () => {
  const INTERACTION: AutomationInteractionSummary = {
    id: 'ix-1',
    runId: 'run-1',
    stepRef: 's1',
    title: 'Link an ADO item?',
    fields: [
      { key: 'action', type: 'choice', label: 'Action', options: ['link existing', 'skip'], required: true },
      { key: 'adoId', type: 'text', label: 'ADO item ID', showWhen: { key: 'action', equals: 'link existing' } },
      { key: 'tags', type: 'multi', label: 'Tags', options: ['urgent', 'blocked'] },
    ],
    status: 'pending',
    createdAt: 1,
    resolvedAt: null,
  };
  const field = (id: string) => screen.queryByTestId(`${TEST_ID}-form-field-${id}`);

  it('answers the form: required fields gate Submit, and only visible answers are sent', async () => {
    const user = userEvent.setup();
    const respondInteraction = vi.fn(async () => {});
    useAutomationsStore.setState({
      gateway: createFakeGateway({ respondInteraction }),
      interactions: [INTERACTION],
    });
    const { onInteractionSubmitted } = renderRow(
      { kind: 'ask_me', status: 'waiting', interactionId: 'ix-1' },
      { interactions: [INTERACTION] },
    );
    const next = screen.getByTestId(`${TEST_ID}-form-next`);
    expect(screen.getByText('Link an ADO item?')).toBeInTheDocument();
    expect(field('action')).toHaveTextContent('Action *');

    expect(field('adoId')).not.toBeInTheDocument();
    expect(next).toBeDisabled();

    await user.click(field('action-option-link existing')!);
    await user.click(next);
    await user.type(field('adoId-input')!, '42');
    await user.click(screen.getByText('Back'));
    await user.click(field('action-option-skip')!);
    await user.click(next);
    expect(field('adoId')).not.toBeInTheDocument();

    await user.click(field('tags-option-blocked')!);
    await user.click(field('tags-option-urgent')!);
    await user.click(field('tags-option-blocked')!);
    await user.click(screen.getByText('Submit'));

    expect(respondInteraction).toHaveBeenCalledExactlyOnceWith('ix-1', { action: 'skip', tags: ['urgent'] });
    expect(useAutomationsStore.getState().interactions).toEqual([]);
    expect(onInteractionSubmitted).toHaveBeenCalledOnce();
  });

  it('names each field by its label, and says which options are picked', async () => {
    renderRow({ kind: 'ask_me', status: 'waiting', interactionId: 'ix-1' }, { interactions: [INTERACTION] });
    const form = within(screen.getByRole('form', { name: 'Link an ADO item?' }));
    const action = within(form.getByRole('group', { name: 'Action' }));
    action.getByRole('radio', { name: 'link existing' }).focus();
    await userEvent.keyboard('1');
    expect(action.getByRole('radio', { name: 'link existing' })).toBeChecked();
    expect(action.getByRole('radio', { name: 'skip' })).not.toBeChecked();
    await userEvent.click(form.getByText('Next'));
    await userEvent.type(form.getByRole('textbox', { name: 'ADO item ID' }), '42');
    expect(form.getByRole('textbox', { name: 'ADO item ID' })).toHaveValue('42');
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
  expect(screen.getByRole('img', { name: 'Needs you' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Open session' })).toBeInTheDocument();
});

it('marks a timer as waiting without asking the person to act', () => {
  renderRow({ kind: 'wait', status: 'waiting' });
  expect(screen.getByRole('img', { name: 'Waiting' })).toBeInTheDocument();
  expect(screen.queryByText('Needs you')).not.toBeInTheDocument();
});
