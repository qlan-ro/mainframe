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

it('catches a render crash, logs it, copies the component stack it keeps off the card, and recovers on Try again', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const log = vi.spyOn(getHost(), 'log').mockImplementation(() => {});
  const { rerender } = render(boundary(false));
  expect(screen.getByTestId('boom-child-ok')).toBeInTheDocument();
  expect(screen.queryByTestId('error-state-root')).toBeNull();

  rerender(boundary(true));
  expect(screen.queryByText('test-error-message')).toBeNull();
  expect(screen.getByTestId('error-state-root')).not.toHaveTextContent('BoomChild');
  expect(screen.getByTestId('error-state-reload')).toBeInTheDocument();
  expect(log).toHaveBeenCalledExactlyOnceWith(
    'error',
    'mf-error-boundary',
    'test-error-message',
    expect.objectContaining({ componentStack: expect.stringContaining('BoomChild') }),
  );

  await act(async () => {
    fireEvent.click(screen.getByTestId('error-state-copy'));
  });
  expect(writeText).toHaveBeenCalledExactlyOnceWith(
    expect.stringMatching(/test-error-message[\s\S]*Component stack:[\s\S]*BoomChild/),
  );

  rerender(boundary(false));
  fireEvent.click(screen.getByTestId('error-state-retry'));
  expect(screen.queryByTestId('error-state-root')).toBeNull();
  expect(screen.getByTestId('boom-child-ok')).toBeInTheDocument();
});

it('keeps a failed tab inside its pane and hides the fallback on a background tab', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(getHost(), 'log').mockImplementation(() => {});
  const tab = (hidden: boolean) => (
    <MfErrorBoundary part="orders.csv" hidden={hidden}>
      <BoomChild boom />
    </MfErrorBoundary>
  );
  const { rerender } = render(tab(true));
  expect(screen.queryByRole('alert')).toBeNull();
  rerender(tab(false));
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t show orders.csv');
  expect(screen.queryByText('Reload')).toBeNull();
});

it('says the rest keeps working, and that a file is safe only for a file', () => {
  const { rerender } = render(<ErrorState embedded part="the sidebar" error={new Error('raw')} />);
  expect(screen.getByRole('alert')).toHaveTextContent('Everything else keeps working.');
  expect(screen.getByRole('alert')).not.toHaveTextContent('file is safe');
  rerender(<ErrorState embedded file part="orders.csv" error={new Error('raw')} />);
  expect(screen.getByRole('alert')).toHaveTextContent('The file is safe and everything else keeps working.');
});

it('gives the next session a fresh try, and catches that one too when it fails', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(getHost(), 'log').mockImplementation(() => {});
  const chat = (session: string, boom: boolean) => (
    <MfErrorBoundary part="the chat" resetKey={session}>
      <BoomChild boom={boom} />
    </MfErrorBoundary>
  );
  const { rerender } = render(chat('broken', true));
  rerender(chat('broken', false));
  expect(screen.getByRole('alert')).toBeInTheDocument();
  rerender(chat('good', false));
  expect(screen.getByTestId('boom-child-ok')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).toBeNull();
  rerender(chat('also broken', true));
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t show the chat');
  rerender(chat('broken as well', true));
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t show the chat');
});

it('falls back to generic text, copies it alone without a component stack, and reverts the Copied label', async () => {
  vi.useFakeTimers();
  render(<ErrorState error={null} />);
  const fallback = screen.getByText('An unexpected error occurred while rendering this view.');
  const copy = screen.getByTestId('error-state-copy');

  await act(async () => {
    fireEvent.click(copy);
  });
  expect(writeText).toHaveBeenCalledExactlyOnceWith(fallback.textContent);
  act(() => void vi.advanceTimersByTime(1399));
  expect(copy).toHaveTextContent('Copied ✓');
  act(() => void vi.advanceTimersByTime(1));
  expect(copy).toHaveTextContent('Copy details');
});
