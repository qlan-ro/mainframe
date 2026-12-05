import { act, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { assistant, plainList, prompt, stamps, tool } from './fixtures';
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

it('takes over a published artifact row without adding a details toggle', async () => {
  vi.useFakeTimers();
  show(
    [
      prompt('Publish the report'),
      assistant(
        [
          tool({
            toolCallId: 'published',
            toolName: 'Artifact',
            args: { action: 'publish', title: 'Weekly report' },
            result: 'Published at https://claude.ai/artifact/example',
          }),
        ],
        'a',
        { running: true, stamps: stamps('user', ['work']) },
      ),
    ],
    { isRunning: true, scroll: plainList() },
  );

  const row = screen.getByTestId('chat-row-published');
  expect(within(row).getByText('Weekly report')).toBeVisible();
  expect(within(row).getByRole('button', { name: 'Open the artifact' })).toBeVisible();
  await advance(1000);
  expect(screen.queryByTestId('chat-turn-progress-text')).toBeNull();

  await advance(4000);
  expect(within(row).getByTestId('chat-turn-progress-text')).toHaveTextContent('Thinking');
  expect(screen.getAllByTestId('chat-turn-progress-text')).toHaveLength(1);
  expect(within(row).queryByTestId('chat-row-published-toggle')).toBeNull();
});
