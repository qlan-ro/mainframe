import { useIndexHintReveal } from '@/features/shortcuts/index-hints';
import { useKeybindingsStore } from '@/features/shortcuts/keybindings-store';
import { TooltipProvider } from '../tooltip';
import { HoverCard, HoverCardTrigger, HoverCardContent } from '../hover-card';
/** The two tooltip wrappers: `Hint` around a control, `TruncatedWithTooltip` around a label that may be cut off. */
import { useRef } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { Hint } from '../hint';
import { FadeLabel } from '../fade-label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../tabs';
import { TruncatedWithTooltip } from '../truncated-with-tooltip';

const tooltip = () => screen.queryByRole('tooltip');

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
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

it('TruncatedWithTooltip always offers a richer tooltip: after the delay on hover, at once on focus', async () => {
  vi.useFakeTimers();
  render(<TruncatedWithTooltip text="file.ts" tooltip="/workspace/file.ts" disableHoverableContent tabIndex={0} />);
  const label = screen.getByText('file.ts');
  fireEvent.pointerMove(label, { pointerType: 'mouse' });
  await act(() => vi.advanceTimersByTimeAsync(499));
  expect(tooltip()).toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(tooltip()).toHaveTextContent('/workspace/file.ts');
  fireEvent.pointerLeave(label, { pointerType: 'mouse' });
  expect(tooltip()).toBeNull();
  fireEvent.focus(label);
  expect(tooltip()).toHaveTextContent('/workspace/file.ts');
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

it.each([
  ['only the key while the button shows the label', 80, false],
  ['the label with the key once the button hides it', 0, true],
])('shows %s', (_case, width, named) => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(width);
  const Review = () => {
    const words = useRef<HTMLSpanElement>(null);
    return (
      <Hint label="Review 4 files" shortcut="app.review" visibleLabel={words}>
        <button>
          <span ref={words}>Review 4 files</span>
        </button>
      </Hint>
    );
  };
  render(<Review />);
  fireEvent.focus(screen.getByRole('button'));
  expect(tooltip()?.querySelector('kbd')).toBeInTheDocument();
  expect(tooltip()?.textContent?.includes('Review 4 files')).toBe(named);
});

/** Gives every label one width, as a sidebar the person drags does. */
function sizeLabels() {
  let width = 300;
  const measured: ((entries: []) => void)[] = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private measure: (entries: []) => void) {}
      observe(element: HTMLElement) {
        if (element.dataset.slot === 'fade-label') measured.push(this.measure);
      }
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(200);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(() => width);
  return (next: number) =>
    act(() => {
      width = next;
      for (const measure of measured) measure([]);
    });
}

it('opens nothing for a cut-off name whose row shows it in a card', async () => {
  vi.useFakeTimers();
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(200);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(100);
  render(<FadeLabel tooltip={null}>a session with a long name</FadeLabel>);
  fireEvent.pointerMove(screen.getByText('a session with a long name'), { pointerType: 'mouse' });
  await act(() => vi.advanceTimersByTimeAsync(600));
  expect(tooltip()).toBeNull();
});

it('opens nothing for names the pointer rested on before they were cut off', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  const resize = sizeLabels();
  render(['ledger', 'atlas'].map((name) => <FadeLabel key={name}>{name}</FadeLabel>));
  for (const name of ['ledger', 'atlas']) {
    await user.hover(screen.getByText(name));
    await act(() => vi.advanceTimersByTimeAsync(600));
  }
  await user.unhover(screen.getByText('atlas'));
  resize(100);
  expect(tooltip()).toBeNull();
  await user.hover(screen.getByText('ledger'));
  await act(() => vi.advanceTimersByTimeAsync(600));
  expect(tooltip()).toHaveTextContent('ledger');
  resize(300);
  expect(tooltip()).toBeNull();
  resize(100);
  expect(tooltip()).toBeNull();
});

it('opens a cut-off name with its own control, one at a time, and not with the page around it', async () => {
  const user = userEvent.setup();
  sizeLabels()(100);
  render(
    <Tabs defaultValue="members">
      <TabsList>
        <TabsTrigger value="members">Members</TabsTrigger>
      </TabsList>
      <TabsContent value="members">
        <FadeLabel>librarian@example.test</FadeLabel>
        <button>
          <FadeLabel>reviewer@example.test</FadeLabel>
        </button>
        <div role="listitem" tabIndex={0}>
          <FadeLabel>editor@example.test</FadeLabel>
        </div>
      </TabsContent>
    </Tabs>,
  );
  await user.tab();
  await user.tab();
  expect(screen.getByRole('tabpanel')).toHaveFocus();
  expect(tooltip()).toBeNull();
  for (const name of ['librarian', 'reviewer', 'editor']) {
    await user.tab();
    expect(tooltip()).toHaveTextContent(name);
  }
});

it('opens no label for a row that takes the focus from a press, and one for the keyboard after a drag', async () => {
  const user = userEvent.setup();
  sizeLabels()(100);
  render(
    <button>
      <FadeLabel>Reconcile the November export</FadeLabel>
    </button>,
  );
  const row = screen.getByRole('button');
  await user.click(row);
  expect(row).toHaveFocus();
  expect(tooltip()).toBeNull();
  fireEvent.pointerDown(row);
  fireEvent.pointerCancel(row);
  act(() => row.blur());
  await user.tab();
  expect(tooltip()).toHaveTextContent('Reconcile the November export');
});

it('shows one card at a time while the pointer goes down a list', async () => {
  vi.useFakeTimers();
  render(
    <TooltipProvider>
      {['First', 'Second'].map((name) => (
        <HoverCard key={name}>
          <HoverCardTrigger>{name}</HoverCardTrigger>
          <HoverCardContent>{name} details</HoverCardContent>
        </HoverCard>
      ))}
    </TooltipProvider>,
  );
  const [first, second] = [screen.getByText('First'), screen.getByText('Second')];
  fireEvent.pointerOver(first, { pointerType: 'mouse' });
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(screen.getByText('First details')).toBeInTheDocument();
  fireEvent.pointerOut(first, { pointerType: 'mouse' });
  fireEvent.pointerOver(second, { pointerType: 'mouse' });
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(screen.getByText('Second details')).toBeInTheDocument();
  expect(screen.queryByText('First details')).toBeNull();
});
