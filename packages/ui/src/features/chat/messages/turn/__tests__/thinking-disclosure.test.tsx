import { act, fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { assistant, bash, denied, failed, plainList, prompt, stamps, text, tool } from './fixtures';
import { show } from './transcript-harness';
vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));

vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));

beforeEach(() => useUiPrefs.setState({ finishedWork: 'fold', showRunningSteps: false }));
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('the retained command group', () => {
  it.each([false, true])('takes over a settled group on mount (split messages: %s)', async (split) => {
    vi.useFakeTimers();
    const commands = [
      bash('a', 'ls'),
      bash('b', 'pwd'),
      bash('c', 'cat README.md', {
        args: { command: 'cat README.md', description: 'Read the project guide' },
      }),
    ];
    const messages = [
      prompt('Check the project'),
      ...(split
        ? [
            assistant([text('Checking the project.')], 'commentary', {
              stamps: stamps('user', ['work']),
            }),
          ]
        : []),
      assistant(commands, 'commands', { stamps: stamps('user', ['work', 'work', 'work']) }),
    ];
    const view = show(messages, { isRunning: true, scroll: plainList() });
    const row = screen.getByRole('button', { name: /^Done: Read the project guide/ });
    const work = row.closest('[data-work-turn]');
    const commandHeight = [...row.parentElement!.classList].find((name) => name.startsWith('min-h-'));
    const status = within(row.parentElement!).getByRole('status');
    expect(status).toBeEmptyDOMElement();
    await advance(4999);
    expect(row).toHaveAccessibleName(/^Done: Read the project guide/);
    expect(screen.queryByText('Thinking')).toBeNull();
    await advance(1);
    expect(screen.getAllByTestId('chat-turn-progress-text')).toHaveLength(1);
    expect(row).toHaveAccessibleName('Thinking');
    const thinkingLine = screen.getByTestId('chat-turn-progress-text').closest('[data-slot=trace-line]');
    expect(thinkingLine).toHaveClass(commandHeight!);
    expect(screen.getByTestId('chat-turn-progress-text').closest('[data-work-turn]')).toBe(work);
    const trigger = screen.getByRole('button', { name: 'Thinking' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    vi.useRealTimers();
    const keyboard = userEvent.setup();
    trigger.focus();
    await keyboard.keyboard('{Enter}');
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await keyboard.keyboard('[Space]');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(trigger);
    expect(status).toHaveTextContent('Thinking');
    expect(trigger).not.toContainElement(status);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('chat-step-group-a-body')).toHaveTextContent('pwd');
    view.update([
      ...messages,
      assistant([text('Checking the result.')], 'commentary', { stamps: stamps('user', ['work']) }),
    ]);
    expect(screen.getByRole('button', { name: /Ran 3 commands/ })).toHaveAttribute('aria-expanded', 'true');
  });

  it('takes over when settled commands arrive in an already mounted live turn', async () => {
    vi.useFakeTimers();
    const messages = [
      prompt('Check the project'),
      assistant([text('Checking the project.')], 'commentary', { stamps: stamps('user', ['work']) }),
    ];
    const view = show(messages, { isRunning: true, scroll: plainList() });
    expect(screen.queryByRole('button', { name: /Ran 2 commands/ })).toBeNull();

    view.update([
      ...messages,
      assistant(
        [
          bash('a', 'ls'),
          bash('b', 'sed -n 1,9p src/a.rs', {
            providerMetadata: {
              codex: { commandActions: [{ type: 'read', command: 'sed', name: 'a.rs', path: 'src/a.rs' }] },
            },
          }),
        ],
        'commands',
        { stamps: stamps('user', ['work', 'work']) },
      ),
    ]);
    const row = screen.getByRole('button', { name: 'Done: Read src/a.rs' });
    const work = row.closest('[data-work-turn]');
    await advance(4999);
    expect(screen.queryByText('Thinking')).toBeNull();
    await advance(1);
    expect(screen.getAllByTestId('chat-turn-progress-text')).toHaveLength(1);
    expect(screen.getByTestId('chat-turn-progress-text').closest('[data-work-turn]')).toBe(work);
    expect(row).toHaveAccessibleName('Thinking');
    expect(screen.getAllByTestId('chat-turn-progress')).toHaveLength(1);
  });
});

it('summarizes earlier groups and restores the summary when the turn ends', () => {
  const messages = [
    prompt('Check the project'),
    assistant([bash('a', 'ls'), bash('b', 'pwd'), text('The project is here.')], 'earlier', {
      stamps: stamps('user', ['work', 'work', 'work']),
    }),
    assistant([bash('c', 'git status'), bash('d', 'git diff', failed)], 'tail', {
      stamps: stamps('user', ['work', 'work']),
    }),
  ];
  const view = show(messages, { isRunning: true, scroll: plainList() });
  expect(screen.getByTestId('chat-step-group-a-toggle')).toHaveAccessibleName('Done: Ran 2 commands');
  expect(screen.getByTestId('chat-step-group-c-toggle')).toHaveAccessibleName(/Failed to run git diff/);
  expect(screen.getByTestId('chat-step-group-c-toggle')).toHaveTextContent('1 failed');
  view.update(messages, { isRunning: false });
  fireEvent.click(screen.getByRole('button', { name: /Worked/ }));
  expect(screen.getByTestId('chat-step-group-c-toggle')).toHaveAccessibleName('Done: Ran 2 commands, 1 failed');
});

it('shows the denied final call in a folded MCP repeat at the tail', () => {
  const toolName = 'mcp__linear__get_issue';
  const calls = [
    tool({ toolCallId: 'm1', toolName, args: { id: 'TEST-1' } }),
    tool({ toolCallId: 'm2', toolName, args: { id: 'TEST-2' }, ...denied }),
  ];
  show([prompt('Check both issues'), assistant(calls, 'tail', { stamps: stamps('user', ['work', 'work']) })], {
    isRunning: true,
    scroll: plainList(),
  });

  const row = screen.getByTestId('chat-step-group-m1-toggle');
  expect(row).toHaveAccessibleName(/^Denied calling get_issue\s*on Linear/);
  expect(row).toHaveTextContent(/^Denied calling get_issue\s*on Linear/);
  expect(screen.getByTestId('chat-step-group-m1-receipt')).toHaveTextContent(/^1 denied$/);

  fireEvent.click(row);
  const repeat = screen.getByTestId('chat-step-repeat-m1-toggle');
  expect(repeat).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(repeat);
  expect(screen.getByTestId('chat-row-m2-toggle')).toHaveAccessibleName(/^Denied calling get_issue\s*on Linear/);
});
