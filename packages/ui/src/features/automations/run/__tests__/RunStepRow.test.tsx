/**
 * RunStepRow — one timeline row. The wire entry carries no title, kept-going or progress flag, so
 * each is derived from the run's automation definition (`run-timeline.ts`) and shown here.
 */
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AutomationInteractionSummary, AutomationStep, AutomationTimelineEntry } from '../../contract';
import { createFakeGateway } from '../../data/__tests__/fake-gateway';
import { useAutomationsStore } from '../../data/use-automations-store';
import { RunStepRow } from '../RunStepRow';

const TEST_ID = 'automations-run-step-s1';

function renderRow(
  entry: Partial<AutomationTimelineEntry>,
  { timeline = [], ...props }: Partial<Omit<ComponentProps<typeof RunStepRow>, 'entry'>> = {},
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
      entry={own}
      timeline={[own, ...timeline]}
      steps={[]}
      catalog={[]}
      interactions={[]}
      {...handlers}
      {...props}
    />,
  );
  return handlers;
}

describe('header', () => {
  const ASK: AutomationStep = { id: 's1', kind: 'ask_me', title: 'Health check-in', fields: [] };
  const NOTIFY: AutomationStep = { id: 's1', kind: 'notify', message: [] };
  const KEEP_GOING: AutomationStep = { ...NOTIFY, keepGoing: true };

  it.each<[string, Partial<AutomationTimelineEntry>, AutomationStep[], string]>([
    ['step title, sub-second run', { kind: 'ask_me', startedAt: 0, finishedAt: 600 }, [ASK], 'Health check-in0.6s'],
    ['verb label when the definition is gone', { kind: 'notify' }, [], 'Notify me'],
    ['whole seconds from a second up', { startedAt: 0, finishedAt: 1000 }, [], 'Ask agent1s'],
    ['whole seconds under a minute', { startedAt: 500, finishedAt: 22_500 }, [], 'Ask agent22s'],
    ['minutes from a minute up', { startedAt: 0, finishedAt: 60_000 }, [], 'Ask agent1m 0s'],
    ['minutes and seconds', { startedAt: 0, finishedAt: 100_000 }, [], 'Ask agent1m 40s'],
    ['no duration without an end', { status: 'running', startedAt: 0 }, [], 'Ask agent'],
    ['no duration without a start', { finishedAt: 1000 }, [], 'Ask agent'],
    ['kept going after a failure', { kind: 'notify', status: 'failed' }, [KEEP_GOING], 'Notify meKept going'],
    ['a failure that stopped the run', { kind: 'notify', status: 'failed' }, [NOTIFY], 'Notify me'],
    ['a failure with its definition gone', { kind: 'notify', status: 'failed' }, [], 'Notify me'],
    ['keepGoing on a step that succeeded', { kind: 'notify' }, [KEEP_GOING], 'Notify me'],
  ])('%s', (_name, entry, steps, text) => {
    renderRow(entry, { steps });
    expect(screen.getByTestId(TEST_ID).textContent).toBe(text);
    expect(screen.queryByTestId(`${TEST_ID}-toggle`)).not.toBeInTheDocument();
  });

  it.each([
    ['running', [], 'Repeat for each'],
    ['running', [1, 2], 'Repeat for each · Iteration 2'],
    ['succeeded', [1], 'Repeat for each · 1 iteration'],
    ['succeeded', [1, 2, 3], 'Repeat for each · 3 iterations'],
  ] as const)('a %s repeat after iterations %j reads its progress', (status, iterations, label) => {
    const repeat: AutomationStep = {
      id: 's1',
      kind: 'repeat',
      items: { stepId: 'list', output: 'prs' },
      steps: [{ id: 'review', kind: 'ask_agent', prompt: [] }],
    };
    const timeline = iterations.map((n): AutomationTimelineEntry => ({
      stepRef: `review#${n}`,
      stepId: 'review',
      kind: 'ask_agent',
      status: 'succeeded',
    }));
    renderRow({ kind: 'repeat', status }, { steps: [repeat], timeline });
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.queryAllByText('No iterations yet.')).toHaveLength(iterations.length ? 0 : 1);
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
    const submit = screen.getByTestId(`${TEST_ID}-form-submit`);
    expect(screen.getByText('Link an ADO item?')).toBeInTheDocument();
    expect(field('action')).toHaveTextContent('Action *');
    expect(field('tags')).toHaveTextContent('Tags');
    expect(field('adoId')).not.toBeInTheDocument();
    expect(submit).toBeDisabled();

    await user.click(field('action-option-link existing')!);
    await user.type(field('adoId-input')!, '42');
    await user.click(field('action-option-skip')!);
    expect(field('adoId')).not.toBeInTheDocument();

    await user.click(field('tags-option-blocked')!);
    await user.click(field('tags-option-urgent')!);
    await user.click(field('tags-option-blocked')!);
    await user.click(submit);

    expect(respondInteraction).toHaveBeenCalledExactlyOnceWith('ix-1', { action: 'skip', tags: ['urgent'] });
    expect(useAutomationsStore.getState().interactions).toEqual([]);
    expect(onInteractionSubmitted).toHaveBeenCalledOnce();
  });
});
