/** A draft's captures and code annotations as cards: what they say, and what their controls do. */
import { beforeEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';

const FILES = vi.hoisted(() => []);
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (sel: (s: unknown) => unknown) =>
    sel({ threadListItem: { id: 't1' }, composer: { attachments: FILES } }),
  ComposerPrimitive: { Attachments: () => null },
  AttachmentPrimitive: { Remove: ({ children }: { children: React.ReactNode }) => <>{children}</> },
}));

import { ComposerAttachments } from '../../attachments/ComposerAttachmentStrip';
import { draftItemsOf, useDraftContent, type NewDraftItem } from '../draft-content-store';

const ELEMENT: NewDraftItem = {
  kind: 'capture',
  type: 'element',
  imageDataUrl: 'data:image/png;base64,AAAA',
  selector: '.capsule .reset',
  note: 'Show the next reset',
};
const REGION: NewDraftItem = {
  kind: 'capture',
  type: 'screenshot',
  imageDataUrl: 'data:image/png;base64,BBBB',
  region: { w: 640.4, h: 180 },
  note: '',
};
const CODE: NewDraftItem = {
  kind: 'code',
  filePath: 'crates/quota/src/codex.rs',
  startLine: 32,
  endLine: 38,
  lineContent: 'x',
  note: 'Keep resets_at',
};

const add = (...items: NewDraftItem[]) => useDraftContent.getState().add('t1', items);
const notes = () => draftItemsOf('t1').map((item) => item.note);

function strip() {
  return render(
    <TooltipProvider>
      <div data-testid="chat-composer">
        <ComposerAttachments />
        <textarea data-testid="chat-composer-input" />
      </div>
    </TooltipProvider>,
  );
}

beforeEach(() => {
  useDraftContent.setState({ byThread: {} });
});

it('say what an element, a region and code lines are, with the rest in the tooltip', async () => {
  strip();
  expect(screen.getByTestId('composer-attachments')).toBeEmptyDOMElement();
  act(() => add(ELEMENT, REGION, CODE));

  const [element, region] = screen.getAllByTestId('composer-capture-tile');
  expect(element).toHaveTextContent('Show the next reset');
  expect(element).toHaveTextContent('.capsule .reset');
  expect(element!.querySelector('img')).toHaveAttribute('src', 'data:image/png;base64,AAAA');
  expect(region).toHaveTextContent('Region 640 × 180Add a note');
  const [code] = screen.getAllByTestId('composer-code-tile');
  expect(code).toHaveTextContent(/^rs.*codex\.rs:32–38Keep resets_at$/);

  fireEvent.focus(within(code!).getByTestId('composer-draft-item-remove'));
  expect(await screen.findByRole('tooltip')).toHaveTextContent('crates/quota/src/codex.rs:32–38 · Keep resets_at');
});

it('remove the one they belong to, and number the rest again', () => {
  add(ELEMENT, { ...ELEMENT, note: 'second' } as NewDraftItem);
  strip();
  fireEvent.click(screen.getByRole('button', { name: 'Remove element1' }));
  expect(notes()).toEqual(['second']);
  expect(screen.getByRole('button', { name: 'Edit the note on element1' })).toBeInTheDocument();
});

it('take a first note from the keyboard, on the last of 50 captures', async () => {
  const user = userEvent.setup();
  add(...Array.from({ length: 50 }, () => REGION));
  strip();

  expect(screen.getAllByTestId('composer-capture-tile')).toHaveLength(50);
  screen.getByRole('button', { name: 'Add a note on screenshot50' }).focus();
  await user.keyboard('{Enter}');
  const input = await screen.findByTestId('composer-note-input');
  expect(input).toHaveFocus();
  await user.keyboard('Last');
  expect(screen.getByTestId('composer-note-input')).toBe(input);
  await user.keyboard(' capture{Escape}');
  await waitFor(() => expect(screen.queryByTestId('composer-note-input')).toBeNull());
  expect(notes().pop()).toBe('Last capture');
  expect(screen.getAllByTestId('composer-capture-tile').pop()).toHaveTextContent('Last capture');
  expect(screen.getByRole('button', { name: 'Edit the note on screenshot50' })).toHaveFocus();

  screen.getByRole('button', { name: 'Remove screenshot50' }).focus();
  await user.keyboard('{Enter}');
  expect(screen.getAllByTestId('composer-capture-tile')).toHaveLength(49);
});

it('edit a note from the tile: a blank one counts as none, and Enter closes but ⇧↵ does not', async () => {
  add(CODE);
  strip();
  fireEvent.click(screen.getByRole('button', { name: 'Edit the note on codex.rs:32–38' }));
  const input = await screen.findByTestId('composer-note-input');
  expect(input).toHaveValue('Keep resets_at');

  fireEvent.change(input, { target: { value: '  ' } });
  expect(within(screen.getByTestId('composer-code-tile')).getByText('Add a note')).toBeInTheDocument();
  expect(input).toHaveValue('  ');

  fireEvent.change(input, { target: { value: 'Keep both' } });
  expect(notes()).toEqual(['Keep both']);
  fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
  expect(screen.getByTestId('composer-note-input')).toBeInTheDocument();
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(screen.queryByTestId('composer-note-input')).toBeNull());
});

it('bring the caret to their composer’s field when added, not when edited, removed or there already', () => {
  add(CODE, ELEMENT);
  strip();
  const field = screen.getByTestId('chat-composer-input');
  const first = () => draftItemsOf('t1')[0]!.id;
  act(() => useDraftContent.getState().setNote('t1', first(), 'x'));
  act(() => useDraftContent.getState().remove('t1', first()));
  expect(field).not.toHaveFocus();
  act(() => add(CODE));
  expect(field).toHaveFocus();
});

it('groups notes by full path and edits the selected line only', () => {
  add(CODE, { ...CODE, startLine: 8, endLine: 8, note: 'earlier' } as NewDraftItem);
  strip();
  fireEvent.click(screen.getByTestId('composer-code-tile'));
  expect(screen.queryByTestId('composer-note-input')).toBeNull();
  fireEvent.click(screen.getByText('earlier'));
  fireEvent.change(screen.getByLabelText('Note on line 8'), { target: { value: 'updated' } });
  expect(notes()).toEqual(['Keep resets_at', 'updated']);
  fireEvent.click(screen.getByRole('button', { name: 'Remove note on line 8' }));
  expect(notes()).toEqual(['Keep resets_at']);
});

it.each<[string, NewDraftItem, string, RegExp]>([
  [
    'code',
    { ...CODE, startLine: 50, endLine: 53, note: '', lineContent: 'return cached;' },
    'composer-code-tile',
    /return cached;/,
  ],
  [
    'a quote',
    { kind: 'quote', quote: 'It runs at noon.', source: 'From the reply', note: '' },
    'composer-quote-card',
    /It runs at noon\.From the reply/,
  ],
  ['a capture', REGION, 'composer-capture-tile', /screenshot1 · Region 640 × 180/],
  ['a whole page', { ...REGION, region: undefined }, 'composer-capture-tile', /screenshot1 · Whole page/],
])(
  'opens the note of %s picked without words, and Enter goes back to the message',
  async (_what, item, card, preview) => {
    strip();
    act(() => add(item));
    expect(screen.getByTestId(card)).toHaveTextContent('Add a note');
    expect(screen.getByTestId(card)).not.toHaveTextContent('screenshot1');
    const input = await screen.findByTestId('composer-note-input');
    await waitFor(() => expect(input).toHaveFocus());
    expect(screen.getByRole('dialog')).toHaveTextContent(preview);
    fireEvent.change(input, { target: { value: 'Why?' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(screen.getByTestId('chat-composer-input')).toHaveFocus());
    expect(screen.getByTestId(card)).toHaveTextContent('Why?');
  },
);

it('takes a new selection into the card of its file and opens its row', async () => {
  add(CODE);
  strip();
  act(() => add({ ...CODE, startLine: 50, endLine: 53, note: '', lineContent: 'let reset = true;' }));
  expect(screen.getAllByTestId('composer-code-tile')).toHaveLength(1);
  expect(screen.getByTestId('composer-file-notes')).toHaveTextContent('codex.rsSee 2 notes');
  const input = await screen.findByLabelText('Note on line 50–53');
  fireEvent.change(input, { target: { value: 'Separate' } });
  expect(notes()).toEqual(['Keep resets_at', 'Separate']);
});

it('keeps the note of a file that is gone, until the person removes it', () => {
  useDraftContent.getState().noteOn('t1', { on: 'file', id: 'gone', name: 'image.png' }, 'Too wide');
  strip();
  expect(screen.getByTestId('composer-left-note')).toHaveTextContent('image.pngToo wide');
  fireEvent.click(screen.getByRole('button', { name: 'Remove image.png' }));
  expect(notes()).toEqual([]);
});

it('undo restores the removed group in place alongside newer notes and edits', async () => {
  add(ELEMENT, CODE, REGION, { ...CODE, note: 'Second' });
  strip();
  render(<Toaster />);
  fireEvent.click(screen.getByRole('button', { name: 'Remove 2 notes on codex.rs' }));
  expect(notes()).toEqual(['Show the next reset', '']);
  act(() => {
    useDraftContent.getState().setNote('t1', draftItemsOf('t1')[0]!.id, 'Changed');
    add({ ...CODE, note: 'Third' });
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Undo' }));
  expect(notes()).toEqual(['Changed', 'Keep resets_at', '', 'Second', 'Third']);
});
