import { act, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { assistant, bash, denied, plainList, prompt, stamps } from './fixtures';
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

it('keeps the denial details available when Thinking takes over', async () => {
  vi.useFakeTimers();
  show(
    [
      prompt('Check the project'),
      assistant([bash('a', 'ls', { ...denied, result: '' })], 'a', {
        running: true,
        stamps: stamps('user', ['work']),
      }),
    ],
    { isRunning: true, scroll: plainList() },
  );

  const row = screen.getByTestId('chat-row-a');
  const original = within(row).getByTestId('chat-row-a-toggle');
  fireEvent.click(original);
  expect(within(row).getByText('Denied before it ran')).toBeVisible();
  fireEvent.click(original);

  await advance(5000);
  const trigger = within(row).getByRole('button', { name: 'Thinking' });
  fireEvent.click(trigger);
  expect(trigger).toHaveAttribute('aria-expanded', 'true');
  expect(within(row).getByText('Denied before it ran')).toBeVisible();
});
