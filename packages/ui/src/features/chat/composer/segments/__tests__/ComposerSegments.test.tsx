/**
 * The committed quote+prose boxes above the live field, and the pending quote's pill. The live field is a stub in
 * a wrapper of its own: the component must find it from the composer root, not from its own parent.
 */
import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, within, act, waitFor } from '@testing-library/react';
import {
  FIELD_MODES,
  RuntimeShell,
  chipsIn,
  fieldText,
  placeholderOf,
  replaceText,
  setFieldMode,
} from '../../__tests__/composer-field-driver';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { Composition } from '../segment-model';
import { useComposerSegments } from '../segment-store';
import { ComposerSegments } from '../ComposerSegments';

const THREAD_ID = 'thread-1';

function Harness() {
  return (
    <TooltipProvider>
      <RuntimeShell>
        <div data-testid="chat-composer">
          <div data-testid="composer-dropzone">
            <ComposerSegments threadId={THREAD_ID} />
          </div>
          <div data-testid="composer-scroll-wrapper">
            <textarea data-testid="chat-composer-input" defaultValue="typed draft" />
          </div>
        </div>
      </RuntimeShell>
    </TooltipProvider>
  );
}

function findSegment(id: string): HTMLElement {
  const segment = screen.getAllByTestId('composer-segment').find((el) => el.dataset.segmentId === id);
  expect(segment).toBeDefined();
  return segment!;
}

/** The segment's prose field. In chip mode it is a lazy chunk, which can take over the default 1 s to load. */
function segmentInput(id: string): Promise<HTMLElement> {
  return within(findSegment(id)).findByTestId('composer-segment-input', undefined, { timeout: 5000 });
}

function show(composition: Partial<Composition>) {
  useComposerSegments.setState({ byThread: { [THREAD_ID]: { committed: [], liveQuote: null, ...composition } } });
  return render(<Harness />);
}

beforeEach(() => {
  useComposerSegments.setState({ byThread: {} });
});

it('the pending quote is a pill that brings the caret to the live field, and goes without touching its text', () => {
  render(<Harness />);
  const live = screen.getByTestId('chat-composer-input');
  expect(screen.queryByTestId('composer-segments')).toBeNull();
  expect(live).not.toHaveFocus();

  act(() => useComposerSegments.getState().append(THREAD_ID, { quote: 'Q1', liveText: '' }));
  expect(live).toHaveFocus();
  expect(screen.getByTestId('composer-quote-preview')).toHaveTextContent('Q1');
  // Its prose is the live field's: no box of its own.
  expect(screen.queryByTestId('composer-segment')).toBeNull();
  expect(document.querySelectorAll('textarea')).toHaveLength(1);

  fireEvent.click(screen.getByRole('button', { name: 'Remove this quote' }));
  expect(screen.queryByTestId('composer-segments')).toBeNull();
  expect(live).toHaveValue('typed draft');
});

it('a quote is one line, says where it is from, and is whole in its tooltip', async () => {
  const quote = 'The first line of it.\nAnd a second one.';
  const wide = vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(500);
  render(<Harness />);
  act(() => {
    const { append } = useComposerSegments.getState();
    append(THREAD_ID, { quote, liveText: '', source: 'From the reply at 11:27 PM' });
    append(THREAD_ID, { quote: 'next', liveText: 'about the first', source: 'From your message at 11:30 PM' });
  });

  const [committed, live] = screen.getAllByTestId('composer-quote-preview');
  expect(committed).toHaveTextContent('From the reply at 11:27 PM');
  expect(live).toHaveTextContent('From your message at 11:30 PM');
  const line = within(committed!).getByTestId('composer-quote-text');
  fireEvent.focus(line);
  expect((await screen.findByRole('tooltip')).textContent).toBe(quote);
  wide.mockRestore();
});

it('sizes a committed box without shrinking the live field to measure it (#519)', async () => {
  show({ committed: [{ id: 's1', quote: 'Q1', text: 'one\ntwo' }] });
  const input = await segmentInput('s1');
  // Every height written to the live field, even within one task: a height of `auto` there shortens the footer for
  // any layout read before the next write, and the browser clamps the transcript the reader follows.
  const heights: string[] = [];
  const style = input.style;
  const setProperty = style.setProperty.bind(style);
  style.setProperty = (name: string, value: string | null, priority?: string) => {
    if (name === 'height') heights.push(value ?? '');
    setProperty(name, value, priority);
  };
  Object.defineProperty(style, 'height', {
    configurable: true,
    get: () => style.getPropertyValue('height'),
    set: (value: string) => style.setProperty('height', value),
  });
  replaceText(input, 'one\ntwo\nthree');
  await act(async () => Promise.resolve());
  expect(fieldText(input)).toBe('one\ntwo\nthree');
  expect(heights).not.toContain('auto');
});

// The committed box's prose field: run against the textarea and the chip editor alike.
describe.each(FIELD_MODES)('ComposerSegments prose field (%s)', (mode) => {
  beforeEach(() => setFieldMode(mode));
  afterEach(() => setFieldMode('textarea'));

  it('shows a committed segment, with chips only in the chip field, and stores an edit', async () => {
    const { container } = show({
      committed: [
        { id: 's1', quote: 'Q1', text: 'see @src/a.ts' },
        { id: 's2', quote: null, text: 'y' },
      ],
    });
    const input = await segmentInput('s1');
    const segment = within(findSegment('s1'));
    for (const part of [
      segment.getByTestId('composer-quote-preview'),
      segment.getByTestId('composer-quote-dismiss'),
      input,
    ]) {
      expect(part).toHaveAttribute('data-segment-id', 's1');
    }
    await waitFor(() => expect(fieldText(input)).toBe('see @src/a.ts'));
    expect(chipsIn(container)).toEqual(mode === 'chips' ? ['@src/a.ts'] : []);
    expect(placeholderOf(input)).toBe('Add a message…');
    expect(placeholderOf(await segmentInput('s2'))).toBe('Reply to the agent…');

    replaceText(input, 'see @src/a.ts and more');
    await waitFor(() =>
      expect(useComposerSegments.getState().byThread[THREAD_ID]!.committed[0]!.text).toBe('see @src/a.ts and more'),
    );
  });

  it('removing a quote keeps its prose, and takes the box along when there is none', async () => {
    show({
      committed: [
        { id: 's1', quote: 'Q1', text: 'keep me' },
        { id: 's2', quote: 'Q2', text: '' },
      ],
    });
    for (const dismiss of screen.getAllByTestId('composer-quote-dismiss')) fireEvent.click(dismiss);

    expect(screen.queryByTestId('composer-quote-preview')).toBeNull();
    expect(screen.getAllByTestId('composer-segment')).toEqual([findSegment('s1')]);
    const input = await segmentInput('s1');
    await waitFor(() => expect(fieldText(input)).toBe('keep me'));
  });
});
