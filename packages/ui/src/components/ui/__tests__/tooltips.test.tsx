/** The two tooltip wrappers: `Hint` around a control, `TruncatedWithTooltip` around a label that may be cut off. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { Hint } from '../hint';
import { TruncatedWithTooltip } from '../truncated-with-tooltip';

const tooltip = () => screen.queryByRole('tooltip');

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('Hint shows its label on focus and on hover, and keeps the click of its child', async () => {
  const user = userEvent.setup();
  const onClick = vi.fn();
  render(
    <Hint label={<strong>Save file</strong>}>
      <button onClick={onClick}>Save</button>
    </Hint>,
  );
  const button = screen.getByRole('button');
  expect(tooltip()).toBeNull();
  await user.tab();
  expect(button).toHaveFocus();
  expect(tooltip()).toHaveTextContent('Save file');
  await user.tab();
  expect(tooltip()).toBeNull();
  await user.hover(button);
  expect(tooltip()).toHaveTextContent('Save file');
  await user.click(button);
  expect(onClick).toHaveBeenCalledTimes(1);
});

it('Hint leaves its child bare without a label', async () => {
  const user = userEvent.setup();
  for (const label of ['', undefined, null]) {
    const { unmount } = render(
      <Hint label={label}>
        <button>Save</button>
      </Hint>,
    );
    await user.hover(screen.getByRole('button'));
    expect(tooltip(), `label ${label}`).toBeNull();
    unmount();
  }
});

it('TruncatedWithTooltip repeats its text only once that is cut off', async () => {
  const user = userEvent.setup();
  const { container, rerender } = render(<TruncatedWithTooltip text="" />);
  expect(container).toBeEmptyDOMElement();

  rerender(<TruncatedWithTooltip data-testid="label" text="short" />);
  await user.hover(screen.getByTestId('label'));
  expect(tooltip()).toBeNull();
  await user.unhover(screen.getByTestId('label'));

  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(200);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(100);
  rerender(<TruncatedWithTooltip data-testid="label" text="a long label that gets clipped" />);
  await user.hover(screen.getByTestId('label'));
  expect(tooltip()).toHaveTextContent('a long label that gets clipped');
});

it('TruncatedWithTooltip always offers a richer tooltip: at once on focus, after the delay on every hover', async () => {
  vi.useFakeTimers();
  render(
    <TruncatedWithTooltip
      text="file.ts"
      tooltip="/workspace/file.ts"
      delayDuration={500}
      skipDelayDuration={0}
      disableHoverableContent
      tabIndex={0}
    />,
  );
  const label = screen.getByText('file.ts');
  fireEvent.focus(label);
  expect(tooltip()).toHaveTextContent('/workspace/file.ts');
  fireEvent.blur(label);
  for (const visit of ['first', 'second']) {
    fireEvent.pointerMove(label, { pointerType: 'mouse' });
    await act(() => vi.advanceTimersByTimeAsync(499));
    expect(tooltip(), `${visit} hover`).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(tooltip(), `${visit} hover`).toHaveTextContent('/workspace/file.ts');
    fireEvent.pointerLeave(label, { pointerType: 'mouse' });
    await act(() => vi.advanceTimersByTimeAsync(1));
  }
});
