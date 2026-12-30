/**
 * The composer's card and field behaviour, run against both fields: the textarea
 * (the chip setting off) and the Lexical chip field (setting on). Every case drives
 * the field through `composer-field-driver`, so nothing depends on which element it is.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  background,
  cyclePermission,
  Harness,
  settle,
  steering,
  turn,
  type HarnessProps,
} from './composer-field-harness';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AppendMessage } from '@assistant-ui/react';
import { useUiPrefs } from '@/store/ui-prefs';
import { useDraftContent } from '../draft-content/draft-content-store';
import {
  FIELD_MODES,
  fieldText,
  findField,
  placeholderOf,
  replaceText,
  pressKey,
  setFieldMode,
  typeInto,
} from './composer-field-driver';

const steerFlag = (message: AppendMessage) =>
  (message.runConfig as { custom?: Record<string, unknown> } | undefined)?.custom?.mainframeSteer;

const holdsFocus = (field: HTMLElement) => field.contains(document.activeElement);

async function mountFocused(props: HarnessProps = {}) {
  render(<Harness {...props} />);
  const field = await findField();
  act(() => field.focus());
  return field;
}

describe.each(FIELD_MODES)('composer field (%s)', (mode) => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useUiPrefs.setState({ enterWhileRunning: 'queue' });
    steering.can = true;
    turn.waiting = false;
    background.agents = false;
    useDraftContent.setState({ byThread: {} });
    setFieldMode(mode);
  });
  afterEach(() => setFieldMode('textarea'));

  it('keeps command hints out of the draft and offers the last pick first', async () => {
    const field = await mountFocused();
    typeInto(field, '/rev');
    const row = await screen.findByTestId('composer-command-item-review');
    expect(row).toHaveTextContent('PR number');
    expect(row).toHaveTextContent('Review the diff');
    pressKey(field, 'Enter');
    await waitFor(() => expect(fieldText(field)).toBe('/review '));
    expect(await screen.findByRole('status', { name: 'Command argument' })).toHaveTextContent('PR number');
    typeInto(field, '42');
    await waitFor(() => expect(screen.queryByText('PR number')).toBeNull());
    expect(fieldText(field)).toBe('/review 42');
    replaceText(field, '/');
    await screen.findByText('Used lately');
    expect(screen.getByText('All')).toBeVisible();
    expect(screen.getByTestId('composer-command-item-review')).toHaveAttribute('data-highlighted');
  });

  it('shows the field this mode names in the card, with the strip above only in the main variant', async () => {
    const { rerender } = render(<Harness />);
    const field = await findField();

    const overlay = screen.queryAllByTestId('composer-prompt-highlight').length;
    expect([field.tagName, field.getAttribute('contenteditable'), overlay]).toEqual(
      mode === 'chips' ? ['DIV', 'true', 0] : ['TEXTAREA', null, 1],
    );
    // The overlay paints the textarea's text, so the textarea itself shows only a caret. Chips paint their own text.
    expect(['text-transparent', 'caret-foreground'].map((name) => field.classList.contains(name))).toEqual(
      mode === 'chips' ? [false, false] : [true, true],
    );
    expect(field).not.toHaveAttribute('disabled');
    expect(field).toHaveAttribute('role', 'combobox');
    expect(field).toHaveAttribute('aria-expanded', 'false');
    expect(field).toHaveAttribute('aria-haspopup', 'listbox');
    expect(screen.getByTestId('chat-composer')).toContainElement(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByTestId('top-strip-stub')).toBeInTheDocument();

    const toolbar = screen.getByTestId('chat-composer-toolbar');
    expect(toolbar).toHaveAttribute('data-align', 'block-end');
    document.getSelection()!.removeAllRanges();
    act(() => screen.getByTestId('sidebar-row').focus());
    fireEvent.click(toolbar);
    // Lexical focuses by placing the caret, which moves no DOM focus in jsdom.
    const caretAt = () => (mode === 'chips' ? document.getSelection()!.anchorNode : document.activeElement);
    await waitFor(() => expect(field.contains(caretAt())).toBe(true));

    rerender(<Harness variant="side" />);
    expect(screen.queryByTestId('top-strip-stub')).toBeNull();
    expect(screen.getByTestId('chat-composer-input')).toBeInTheDocument();
  });

  it.each<[string, HarnessProps, { steer?: boolean; waiting?: boolean; agents?: boolean }, string]>([
    ['before the first message', {}, {}, 'Ask anything, @ to mention, / for actions'],
    ['once the thread has messages', { started: true }, {}, 'Reply to the agent…'],
    ['mid-run', { started: true, running: true }, {}, 'Enter sends when the agent finishes · Alt+Enter sends now'],
    [
      'mid-run with steer preferred',
      { running: true },
      { steer: true },
      'Enter sends now · Alt+Enter sends when the agent finishes',
    ],
    [
      'while a request is open',
      { started: true },
      { waiting: true },
      'Answer above · Enter sends when the agent finishes',
    ],
    [
      'while background agents run alone',
      { started: true },
      { agents: true },
      'Enter sends when the background agents finish · Alt+Enter sends now',
    ],
  ])('placeholder %s', async (_when, props, { steer, waiting, agents }, expected) => {
    turn.waiting = waiting ?? false;
    background.agents = agents ?? false;
    if (steer) useUiPrefs.setState({ enterWhileRunning: 'steer' });
    render(<Harness {...props} />);
    expect(placeholderOf(await findField())).toBe(expected);
  });

  it('Enter waits for a project, then sends the same text once and clears the field', async () => {
    const onNew = vi.fn();
    const app = render(<Harness needsProject onNew={onNew} />);
    const field = await findField();
    act(() => field.focus());
    typeInto(field, 'hello');
    pressKey(field, 'Enter');
    await settle();
    expect(onNew).not.toHaveBeenCalled();
    expect(fieldText(field)).toBe('hello');
    app.rerender(<Harness onNew={onNew} />);

    pressKey(field, 'Enter');

    await waitFor(() => expect(onNew).toHaveBeenCalled());
    await settle();
    expect(onNew).toHaveBeenCalledTimes(1);
    expect(onNew.mock.calls[0]![0].content).toEqual([{ type: 'text', text: 'hello' }]);
    await waitFor(() => expect(fieldText(field)).toBe(''));
  });

  it.each([
    { prefers: 'queue', altKey: false, steers: undefined, canSteer: true },
    { prefers: 'queue', altKey: true, steers: true, canSteer: true },
    { prefers: 'steer', altKey: false, steers: true, canSteer: true },
    { prefers: 'steer', altKey: true, steers: undefined, canSteer: true },
    { prefers: 'steer', altKey: false, steers: undefined, canSteer: false },
    { prefers: 'steer', altKey: true, steers: undefined, canSteer: false },
    { prefers: 'queue', altKey: false, steers: undefined, canSteer: true, agents: true },
    { prefers: 'queue', altKey: true, steers: true, canSteer: true, agents: true },
    { prefers: 'steer', altKey: false, steers: true, canSteer: true, agents: true },
    { prefers: 'steer', altKey: false, steers: undefined, canSteer: true, waiting: true },
  ] as const)(
    'Enter into work: $prefers preferred, ⌥ $altKey, can steer $canSteer, only agents $agents, waiting $waiting',
    async ({ prefers, altKey, steers, canSteer, ...work }) => {
      background.agents = 'agents' in work;
      turn.waiting = 'waiting' in work;
      useUiPrefs.setState({ enterWhileRunning: prefers });
      steering.can = canSteer;
      const onNew = vi.fn();
      const field = await mountFocused({ running: !background.agents && !turn.waiting, onNew });
      typeInto(field, 'now');

      const event = pressKey(field, 'Enter', { altKey });

      await waitFor(() => expect(onNew).toHaveBeenCalled());
      await settle();
      expect(onNew).toHaveBeenCalledTimes(1);
      expect(steerFlag(onNew.mock.calls[0]![0])).toBe(steers);
      expect(event.defaultPrevented).toBe(true);
    },
  );

  it.each([
    ['@fix', 'composer-mention-session-chat-9', '@Fix login bug '],
    ['/rev', 'composer-command-item-review', '/review '],
  ])('mid-run Enter picks the highlighted row for %s and sends nothing', async (typed, row, text) => {
    const onNew = vi.fn();
    const field = await mountFocused({ running: true, onNew });
    typeInto(field, typed);
    expect(await screen.findByTestId(row)).toHaveAttribute('data-highlighted');
    await settle();

    pressKey(field, 'Enter');

    await waitFor(() => expect(fieldText(field)).toBe(text));
    await settle();
    expect(onNew).not.toHaveBeenCalled();
  });

  it('neither ⇧↵ nor the Enter that ends an input-method word sends', async () => {
    const onNew = vi.fn();
    const field = await mountFocused({ running: true, onNew });
    typeInto(field, 'ni');

    pressKey(field, 'Enter', { isComposing: true, keyCode: 229 } as KeyboardEventInit);
    pressKey(field, 'Enter', { shiftKey: true });

    await settle();
    expect(onNew).not.toHaveBeenCalled();
  });

  it('⇧⇥ cycles the permission mode and keeps the key from leaving the field; plain ⇥ does not', async () => {
    const field = await mountFocused();

    const event = pressKey(field, 'Tab', { shiftKey: true });
    pressKey(field, 'Tab');

    expect(event.defaultPrevented).toBe(true);
    expect(cyclePermission).toHaveBeenCalledTimes(1);
  });

  it('Escape parks focus on the transcript without cancelling, unless something already took the key', async () => {
    const onCancel = vi.fn();
    const field = await mountFocused({ onCancel });
    const taken = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    taken.preventDefault();
    act(() => void field.dispatchEvent(taken));
    expect(holdsFocus(field)).toBe(true);

    // The panels dismiss themselves on a document-level Escape that nothing prevented.
    const seen = vi.fn((event: KeyboardEvent) => event.defaultPrevented);
    document.addEventListener('keydown', seen);
    pressKey(field, 'Escape');
    document.removeEventListener('keydown', seen);

    expect(document.activeElement).toBe(screen.getByTestId('transcript'));
    expect(seen.mock.results.map((result) => result.value)).toEqual([false]);
    // An idle Escape must never reach the runtime's cancel (#324).
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('Escape closes an armed trigger first, so the next Enter is not swallowed (#353)', async () => {
    const onNew = vi.fn();
    const field = await mountFocused({ onNew });
    typeInto(field, '/zzz');

    pressKey(field, 'Escape');
    expect(holdsFocus(field)).toBe(true);

    const enter = pressKey(field, 'Enter');
    await waitFor(() => expect(onNew).toHaveBeenCalled());
    await settle();
    expect(enter.defaultPrevented).toBe(true);
    expect(onNew).toHaveBeenCalledTimes(1);
    expect(onNew.mock.calls[0]![0].content).toEqual([{ type: 'text', text: '/zzz' }]);
  });

  it('a thread switch leaves focus where the user put it (#627)', async () => {
    const { rerender } = render(<Harness threadId="thread-1" />);
    await findField();
    const row = screen.getByTestId('sidebar-row');
    act(() => row.focus());

    rerender(<Harness threadId="thread-2" />);
    await settle();

    expect(document.activeElement).toBe(row);
  });
});
