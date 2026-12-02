/** Failures in a turn: what opens by itself, the record's count and tone, and the press that opens the failed step. */
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { assistant, bash, denied, failed, prompt, running, stamp, stamps, text, tool, user } from './fixtures';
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

  it('counts an unresolved failure in the header and opens the turn on it', async () => {
    show([
      prompt('Hi'),
      assistant([bash('bad', 'vitest', failed), text('Hm')], 'message', {
        stamps: [stamp('user', 'work', { outcome: 'failed' }), stamp('user', 'answer')],
      }),
    ]);
    // The record names the failure in the fail tone (Trace's Whole Turn); beside it, a press opens the turn on it.
    expect(header()).toHaveAccessibleName('Worked, 1 command failed');
    expect(header().querySelector('[data-slot="trace-line"]')).toHaveAttribute('data-status', 'error');
    const count = screen.getByRole('button', { name: 'Show the failed step' });
    expect(count.parentElement).toHaveAttribute('data-retried', 'false');
    fireEvent.click(count);
    await waitFor(() => expect(isOpen()).toBe(true));
    // The last step failed, so its output is already visible.
    expect(await screen.findByTestId('chat-bash-output')).toHaveTextContent('boom');
    await waitFor(() => expect(screen.getByTestId('chat-row-bad-toggle')).toHaveFocus());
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

  it('reads a retried failure in grey and leaves its row closed', async () => {
    show([
      prompt('Hi'),
      assistant([bash('bad', 'vitest', failed), bash('good', 'vitest'), text('ok')], 'message', {
        stamps: [stamp('user', 'work', { outcome: 'retried' }), stamp('user', 'work'), stamp('user', 'answer')],
      }),
    ]);
    expect(header()).toHaveAccessibleName('Worked, 1 failed, retried');
    expect(header().querySelector('[data-slot="trace-line"]')).not.toHaveAttribute('data-status');
    expect(screen.getByRole('button', { name: 'Show the step' }).parentElement).toHaveAttribute('data-retried', 'true');
    fireEvent.click(header());
    // The failed call is a step of its run: the run's row counts it and stays closed.
    expect(screen.getByTestId('chat-step-group-bad')).toHaveAttribute('data-state', 'closed');
    expect(screen.getByTestId('chat-step-group-bad-toggle')).toHaveAccessibleName(/, 1 failed$/);
    fireEvent.click(screen.getByTestId('chat-step-group-bad-toggle'));
    expect(screen.getByTestId('chat-row-bad-toggle')).toHaveAttribute('aria-expanded', 'false');
  });

  it('opens the run a failed step is in when its count is clicked', async () => {
    show([
      prompt('Hi'),
      assistant([bash('bad', 'vitest', failed), bash('good', 'ls'), bash('more', 'pwd'), text('Hm')], 'message', {
        stamps: [stamp('user', 'work', { outcome: 'failed' }), ...stamps('user', ['work', 'work', 'answer'])],
      }),
    ]);
    expect(screen.queryByTestId('chat-row-bad-toggle')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show the failed step' }));
    await waitFor(() => expect(screen.getByTestId('chat-row-bad-toggle')).toHaveFocus());
    expect(screen.getByTestId('chat-step-group-bad')).toHaveAttribute('data-state', 'open');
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
    expect(toggle).toHaveTextContent(/^Worked, 1 command failed$/);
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
