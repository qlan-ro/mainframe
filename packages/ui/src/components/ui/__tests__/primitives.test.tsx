/** What the small primitives add to the element they render. */
import { createPortal } from 'react-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { expect, it } from 'vitest';
import { useTheme } from '@/store/theme';
import { Button } from '../button';
import { CountBadge } from '../count-badge';
import { InputGroup, InputGroupAddon } from '../input-group';
import { ReadMore } from '../read-more';
import { Separator } from '../separator';
import { Toaster } from '../sonner';
import { Trace, TraceCollapsible, TraceCollapsibleTrigger, TraceLine, TraceTitle } from '../trace';

it('Button submits a form only when asked to, and gives a slotted element no type', () => {
  render(
    <>
      <Button>Plain</Button>
      <Button type="submit">Submit</Button>
      <Button asChild>
        <a href="#">Link</a>
      </Button>
    </>,
  );
  expect(screen.getByRole('button', { name: 'Plain' })).toHaveAttribute('type', 'button');
  expect(screen.getByRole('button', { name: 'Submit' })).toHaveAttribute('type', 'submit');
  expect(screen.getByRole('link')).not.toHaveAttribute('type');
});

it('InputGroupAddon hands a click on itself to the field, but not one in a menu it opened', () => {
  render(
    <InputGroup>
      <textarea data-slot="input-group-control" />
      <InputGroupAddon>
        <span>Beside the field</span>
        {createPortal(<div>Menu row</div>, document.body)}
      </InputGroupAddon>
    </InputGroup>,
  );
  fireEvent.click(screen.getByText('Menu row'));
  expect(screen.getByRole('textbox')).not.toHaveFocus();
  fireEvent.click(screen.getByText('Beside the field'));
  expect(screen.getByRole('textbox')).toHaveFocus();
});

it('CountBadge shows only a count above zero', () => {
  const { container, rerender } = render(<CountBadge count={7} />);
  expect(container).toHaveTextContent(/^7$/);
  for (const count of [0, -3]) {
    rerender(<CountBadge count={count} />);
    expect(container, `count ${count}`).toBeEmptyDOMElement();
  }
});

it('ReadMore clamps text past the threshold until the reader expands it', () => {
  const readMore = (length: number) => (
    <ReadMore measureText={'x'.repeat(length)} testId="toggle" contentProps={{ 'data-testid': 'content' }}>
      text
    </ReadMore>
  );
  const { rerender } = render(readMore(600));
  expect(screen.queryByTestId('toggle')).toBeNull();

  rerender(readMore(601));
  const toggle = screen.getByTestId('toggle');
  const content = screen.getByTestId('content');
  expect(toggle).toHaveTextContent('Read more');
  expect(content.style.getPropertyValue('-webkit-line-clamp')).toBe('4');
  // `line-clamp` does not clip a code block in Chromium, so the block ceiling has to.
  expect(content.className).toContain('has-[pre]:max-h-');
  expect(content.style.getPropertyValue('--read-more-lines')).toBe('4');

  fireEvent.click(toggle);
  expect(toggle).toHaveTextContent('Show less');
  expect(content.style.getPropertyValue('-webkit-line-clamp')).toBe('');
  expect(content.className).not.toContain('max-h-');
});

// Only an override under the same modifier makes tailwind-merge drop `self-stretch`, which would pin a divider with a
// fixed height to the top of its row.
it('Separator drops its stretch for `data-vertical:self-center`', () => {
  render(<Separator data-testid="divider" orientation="vertical" className="h-3 data-vertical:self-center" />);
  expect(screen.getByTestId('divider')).toHaveClass('data-vertical:self-center');
  expect(screen.getByTestId('divider').className).not.toContain('self-stretch');
});

it('Toaster follows the theme without a remount', async () => {
  useTheme.setState({ resolvedMode: 'light' });
  render(<Toaster />);
  act(() => void toast('hello'));
  const toaster = () => document.querySelector('[data-sonner-toaster]');
  await waitFor(() => expect(toaster()).toHaveAttribute('data-sonner-theme', 'light'));
  const mounted = toaster();
  act(() => useTheme.setState({ resolvedMode: 'dark' }));
  await waitFor(() => expect(toaster()).toHaveAttribute('data-sonner-theme', 'dark'));
  expect(toaster()).toBe(mounted);
});

it('Trace reads out the status of a row and marks it for styling', () => {
  const labels = {
    running: 'In progress',
    pending: 'To do',
    error: 'Failed',
    warn: 'Needs attention',
    stopped: 'Stopped',
  };
  const statuses = Object.keys(labels) as (keyof typeof labels)[];
  render(
    <Trace>
      {statuses.map((status) => (
        <TraceCollapsible key={status}>
          <TraceCollapsibleTrigger>
            <TraceLine status={status}>
              <TraceTitle>Review setup</TraceTitle>
            </TraceLine>
          </TraceCollapsibleTrigger>
        </TraceCollapsible>
      ))}
    </Trace>,
  );
  for (const status of statuses) {
    const row = screen.getByRole('button', { name: `${labels[status]}: Review setup` });
    expect(row.querySelector('[data-slot=trace-line]')).toHaveAttribute('data-status', status);
  }
});
