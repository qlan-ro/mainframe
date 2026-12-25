import { useIndexHintReveal } from '@/features/shortcuts/index-hints';
import { useKeybindingsStore } from '@/features/shortcuts/keybindings-store';
import { TooltipProvider } from '../tooltip';
import { HoverCard, HoverCardTrigger, HoverCardContent } from '../hover-card';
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
  expect(await screen.findByRole('tooltip')).toHaveTextContent('a long label that gets clipped');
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

it('waits once across labels and cards and resets when the pointer leaves', async () => {
  vi.useFakeTimers();
  render(
    <TooltipProvider>
      <Hint label="Create file">
        <button>New</button>
      </Hint>
      <HoverCard>
        <HoverCardTrigger>Session</HoverCardTrigger>
        <HoverCardContent>Details</HoverCardContent>
      </HoverCard>
    </TooltipProvider>,
  );
  const button = screen.getByText('New');
  const card = screen.getByText('Session');
  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  fireEvent.pointerMove(button, { pointerType: 'mouse' });
  await advance(499);
  expect(tooltip()).toBeNull();
  await advance(1);
  expect(tooltip()).toHaveTextContent('Create file');
  fireEvent.blur(button);
  fireEvent.pointerOver(card, { pointerType: 'mouse' });
  await advance(0);
  expect(screen.getByText('Details')).toBeInTheDocument();
  fireEvent.pointerOut(card, { pointerType: 'mouse' });
  await advance(500);
  await advance(500);
  fireEvent.pointerOver(card, { pointerType: 'mouse' });
  await advance(499);
  expect(screen.queryByText('Details')).toBeNull();
  await advance(1);
  expect(screen.getByText('Details')).toBeInTheDocument();
});

it('shows reassigned shortcuts together while the modifier is held', async () => {
  vi.useFakeTimers();
  function Toolbar() {
    useIndexHintReveal();
    return (
      <>
        <Hint label="Search" shortcut="app.search-palette">
          <button>Search</button>
        </Hint>
        <Hint label="Settings" shortcut="app.settings">
          <button>Settings</button>
        </Hint>
      </>
    );
  }
  render(<Toolbar />);
  const search = screen.getByText('Search');
  const settings = screen.getByText('Settings');
  expect(search).not.toHaveAttribute('data-shortcut');
  fireEvent.keyDown(window, { key: 'Meta', metaKey: true, ctrlKey: true });
  await act(() => vi.advanceTimersByTimeAsync(400));
  expect(search).toHaveAttribute('data-shortcut', 'K');
  expect(settings).toHaveAttribute('data-shortcut', ',');
  act(() => useKeybindingsStore.setState({ overrides: { 'app.search-palette': { code: 'KeyR', mod: true } } }));
  expect(search).toHaveAttribute('data-shortcut', 'R');
  fireEvent.keyUp(window, { key: 'Meta' });
  expect(search).not.toHaveAttribute('data-shortcut');
  expect(settings).not.toHaveAttribute('data-shortcut');
  useKeybindingsStore.setState({ overrides: {} });
});

it('does not repeat a visible button label', () => {
  render(
    <Hint label="Save">
      <button>Save</button>
    </Hint>,
  );
  fireEvent.focus(screen.getByRole('button'));
  expect(tooltip()).toBeNull();
});
