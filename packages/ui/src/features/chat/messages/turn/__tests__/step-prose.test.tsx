import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { AgentSteps } from '../AgentSteps';
import { assistant, bash, prompt, running, stamps, text, tool, TurnFixture, user } from './fixtures';
import { header, show } from './transcript-harness';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));

it.each([true, false])('renders commentary as answer prose (running: %s)', (isRunning) => {
  useUiPrefs.setState({ finishedWork: 'fold' });
  const parts = [tool(), text('I checked **the title**.'), bash('test', 'pnpm test', isRunning ? running : {})];
  const roles = ['work', 'work', 'work'] as const;
  show([
    prompt('Add Rename to the library', 'p', { facts: { durationMs: 1800 } }),
    assistant(isRunning ? parts : [...parts, text('Rename is ready.')], 'a', {
      running: isRunning,
      stamps: stamps('p', isRunning ? roles : [...roles, 'answer']),
    }),
  ]);

  if (!isRunning) {
    expect(header()).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(header());
    expect(screen.getByTestId('chat-answer')).toHaveClass('mf-prose', 'mf-tr-answer', 'mt-1.5');
  }

  const step = screen.getByTestId('chat-step-text');
  expect(step).toHaveClass('mf-prose', 'mf-tr-answer');
  expect(step).not.toHaveClass('text-muted-foreground');
  expect(within(step).getByText('the title').tagName).toBe('STRONG');
});

it('uses prose for commentary in a subagent’s steps', () => {
  render(
    <TurnFixture rootId="agent-prose" messages={[user('Review'), assistant([text('Host')], 'host')]}>
      <AgentSteps
        messages={[
          user('Check the title', 'child-prompt'),
          assistant([bash('read', 'ls'), text('The **title** is correct.')]),
        ]}
        messageId="host"
        toolCallId="agent"
        outcome="going"
      />
    </TurnFixture>,
  );
  expect(screen.getByTestId('chat-step-text')).toHaveClass('mf-prose', 'mf-tr-answer');
});
