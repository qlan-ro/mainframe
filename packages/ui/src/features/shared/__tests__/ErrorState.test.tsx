import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getHost } from '../../../lib/host';
import { ErrorState } from '../ErrorState';
import { MfErrorBoundary } from '../MfErrorBoundary';

const writeText = vi.fn();

beforeEach(() => {
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function BoomChild({ boom }: { boom: boolean }) {
  if (boom) throw new Error('test-error-message');
  return <div data-testid="boom-child-ok">ok</div>;
}

const boundary = (boom: boolean) => (
  <MfErrorBoundary>
    <BoomChild boom={boom} />
  </MfErrorBoundary>
);

it('catches a render crash, logs it, copies the component stack it keeps off the card, and recovers on Try again', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const log = vi.spyOn(getHost(), 'log').mockImplementation(() => {});
  const { rerender } = render(boundary(false));
  expect(screen.getByTestId('boom-child-ok')).toBeInTheDocument();
  expect(screen.queryByTestId('error-state-root')).toBeNull();

  rerender(boundary(true));
  expect(screen.getByText('test-error-message')).toBeInTheDocument();
  expect(screen.getByTestId('error-state-root')).not.toHaveTextContent('BoomChild');
  expect(screen.getByTestId('error-state-reload')).toBeInTheDocument();
  expect(log).toHaveBeenCalledExactlyOnceWith(
    'error',
    'mf-error-boundary',
    'test-error-message',
    expect.objectContaining({ componentStack: expect.stringContaining('BoomChild') }),
  );

  fireEvent.click(screen.getByTestId('error-state-copy'));
  expect(writeText).toHaveBeenCalledExactlyOnceWith(
    expect.stringMatching(/test-error-message[\s\S]*Component stack:[\s\S]*BoomChild/),
  );

  rerender(boundary(false));
  fireEvent.click(screen.getByTestId('error-state-retry'));
  expect(screen.queryByTestId('error-state-root')).toBeNull();
  expect(screen.getByTestId('boom-child-ok')).toBeInTheDocument();
});

it('falls back to generic text, copies it alone without a component stack, and reverts the Copied label', () => {
  vi.useFakeTimers();
  render(<ErrorState error={null} />);
  const fallback = screen.getByText('An unexpected error occurred while rendering this view.');
  const copy = screen.getByTestId('error-state-copy');

  fireEvent.click(copy);
  expect(writeText).toHaveBeenCalledExactlyOnceWith(fallback.textContent);
  act(() => void vi.advanceTimersByTime(1399));
  expect(copy).toHaveTextContent('Copied ✓');
  act(() => void vi.advanceTimersByTime(1));
  expect(copy).toHaveTextContent('Copy details');
});
