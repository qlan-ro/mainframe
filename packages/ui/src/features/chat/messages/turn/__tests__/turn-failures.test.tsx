import { fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { assistant, bash, denied, failed, prompt, running, stamp, text, tool, user } from './fixtures';
import { header, isOpen, show } from './transcript-harness';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));

beforeEach(() => useUiPrefs.setState({ finishedWork: 'fold' }));
afterEach(() => vi.clearAllMocks());

describe('failures', () => {
  it('open by themselves in an artifact’s row', () => {
    const publish = tool({
      toolCallId: 'art',
      toolName: 'Artifact',
      args: { title: 'Plan' },
      ...failed,
      result: 'Denied',
    });
    show([user('Hi'), assistant([publish, text('Hm')])]);
    fireEvent.click(header());
    expect(screen.getByTestId('artifact-card-result')).toHaveTextContent('Denied');
  });

  it('keeps the record neutral for an unresolved failure', async () => {
    show([
      prompt('Hi'),
      assistant([bash('bad', 'vitest', failed), text('Hm')], 'message', {
        stamps: [stamp('user', 'work', { outcome: 'failed' }), stamp('user', 'answer')],
      }),
    ]);
    expect(header()).toHaveAccessibleName('Worked');
    expect(header().querySelector('[data-slot="trace-line"]')).not.toHaveAttribute('data-status', 'error');
    expect(screen.queryByRole('button', { name: 'Show the failed step', hidden: true })).not.toBeInTheDocument();
    fireEvent.click(header());
    // The last step failed, so its output is already visible.
    expect(await screen.findByTestId('chat-bash-output')).toHaveTextContent('boom');
  });

  it('never counts a denied step: the record and its tone stay neutral, and the row stays closed (#563)', () => {
    show([
      prompt('Hi'),
      assistant([bash('ok', 'node --version'), bash('no', 'rm -rf build', denied), text('Fine.')], 'message', {
        // The daemon stamps no outcome on a refused call.
        stamps: [stamp('user', 'work'), stamp('user', 'work'), stamp('user', 'answer')],
      }),
    ]);
    expect(header()).toHaveAccessibleName('Worked');
    expect(header().querySelector('[data-slot="trace-line"]')).not.toHaveAttribute('data-status');
    expect(screen.queryByRole('button', { name: /Show the failed step/ })).toBeNull();
    fireEvent.click(header());
    expect(screen.getByTestId('chat-step-group-ok-toggle')).toHaveAccessibleName('Done: Ran 2 commands, 1 denied');
    expect(isOpen()).toBe(true);
  });

  it('leaves a retried failure closed', () => {
    show([
      prompt('Hi'),
      assistant([bash('bad', 'vitest', failed), bash('good', 'vitest'), text('ok')], 'message', {
        stamps: [stamp('user', 'work', { outcome: 'retried' }), stamp('user', 'work'), stamp('user', 'answer')],
      }),
    ]);
    expect(header()).toHaveAccessibleName('Worked');
    expect(header().querySelector('[data-slot="trace-line"]')).not.toHaveAttribute('data-status');
    expect(screen.queryByRole('button', { name: 'Show the step', hidden: true })).not.toBeInTheDocument();
    fireEvent.click(header());
    // The failed call is a step of its run: the run's row counts it and stays closed.
    expect(screen.getByTestId('chat-step-group-bad')).toHaveAttribute('data-state', 'closed');
    expect(screen.getByTestId('chat-step-group-bad-toggle')).toHaveAccessibleName(/, 1 failed$/);
    fireEvent.click(screen.getByTestId('chat-step-group-bad-toggle'));
    expect(screen.getByTestId('chat-row-bad-toggle')).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('the record’s tone', () => {
  const line = (toggle: HTMLElement) => toggle.querySelector('[data-slot="trace-line"]');

  it('reads muted, not in the fail tone, when the viewer stopped a turn after a command failed', () => {
    show([
      prompt('Hi', 'user', { facts: { end: 'stopped' } }),
      assistant([bash('bad', 'vitest', failed), text('Hm')], 'message', {
        stamps: [stamp('user', 'work', { outcome: 'failed' }), stamp('user', 'answer')],
      }),
    ]);
    const toggle = screen.getByTestId(/^chat-work-toggle-/);
    expect(toggle).toHaveAccessibleName('Stopped: Worked, 1 command failed');
    expect(toggle).toHaveTextContent(/^Stopped: Worked, 1 command failed$/);
    expect(line(toggle)).toHaveAttribute('data-status', 'stopped');
  });

  it('waits on the viewer in the warning tone and still counts a command that failed before', () => {
    // The earlier turn holds a request on the viewer; a newer one runs below it.
    const asked = tool({ ...running, toolCallId: 'gate', toolName: 'Bash', args: { command: 'rm -rf build' } });
    show(
      [
        prompt('Hi', 'u1'),
        assistant([bash('bad', 'vitest', failed), asked], 'a1', {
          stamps: [stamp('u1', 'work', { outcome: 'failed' }), stamp('u1', 'work')],
        }),
        prompt('And then', 'u2'),
        assistant([text('On it')], 'a2', { running: true }),
      ],
      { isRunning: true, pending: ['gate'] },
    );
    const toggle = screen.getByTestId(/^chat-work-toggle-.*a1/);
    expect(toggle).toHaveAccessibleName('Waiting on you, 1 command failed');
    expect(toggle).toHaveTextContent(/^Waiting on you, 1 command failed$/);
    expect(line(toggle)).toHaveAttribute('data-status', 'warn');
  });
});
