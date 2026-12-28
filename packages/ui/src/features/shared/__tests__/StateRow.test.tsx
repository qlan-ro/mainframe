import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { StateRow } from '../StateRow';
import { StateIcon, StateWord } from '../StateWord';

afterEach(() => {
  vi.useRealTimers();
});

it('offers a retry after ten seconds and keeps one retry in flight', async () => {
  vi.useFakeTimers();
  let resolve!: () => void;
  const retry = vi.fn(
    () =>
      new Promise<void>((done) => {
        resolve = done;
      }),
  );
  render(<StateRow state="loading" message="Loading tasks…" onRetry={retry} testId="tasks-retry" />);
  act(() => vi.advanceTimersByTime(9999));
  expect(screen.queryByRole('button')).toBeNull();
  act(() => vi.advanceTimersByTime(1));
  expect(screen.getByText('Still loading tasks…')).toBeVisible();
  expect(screen.getByText('10 s')).toBeVisible();
  fireEvent.click(screen.getByText('Retry'));
  fireEvent.click(screen.getByText('Retrying…'));
  expect(retry).toHaveBeenCalledTimes(1);
  await act(async () => resolve());
  expect(screen.getByText('Retry')).toBeVisible();
});

it('keeps the plain reason and restores Retry on failure', async () => {
  render(
    <StateRow
      state="failed"
      message="Couldn’t load"
      reason="Offline"
      onRetry={async () => {
        throw Error('raw');
      }}
      testId="tasks-retry"
    />,
  );
  await act(async () => {
    fireEvent.click(screen.getByText('Retry'));
  });
  expect(screen.getByRole('alert')).toHaveTextContent(/Couldn’t load.*Offline/);
  expect(screen.getByText('Retry')).toBeEnabled();
});

it('names the specific decision and gives work a nonvisual label', () => {
  const { rerender } = render(<StateWord state="permission" />);
  expect(screen.getByText('Permission')).toBeVisible();
  rerender(<StateWord state="working" />);
  expect(screen.getByRole('status', { name: 'Working' })).toBeVisible();
});

it.each([
  ['permission', 'Permission'],
  ['question', 'Question'],
  ['plan', 'Plan'],
  ['failed', 'Failed'],
  ['needs-you', 'Needs you'],
] as const)('shows %s as an icon and says %s to a screen reader', (state, label) => {
  const { container } = render(<StateIcon state={state} />);
  expect(container.querySelector('svg')).toBeInTheDocument();
  expect(screen.getByText(label)).toHaveClass('sr-only');
});
