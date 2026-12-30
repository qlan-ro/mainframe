/** A long paste becomes a file tile and leaves the draft alone; undo takes it back (C14). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Harness, settle } from './composer-field-harness';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { rememberCopy } from '../../copied-answer';
import { useDraftContent } from '../draft-content/draft-content-store';
import { FIELD_MODES, fieldText, findField, pressKey, setFieldMode, typeInto } from './composer-field-driver';

const DRAFT = 'Existing draft';
const LONG = 'pasted content '.repeat(50);

function paste(field: HTMLElement, text: string, files: File[] = []) {
  const getData = (type: string) => (type === 'text/plain' ? text : '<a href="/example">link</a>');
  return fireEvent.paste(field, { clipboardData: { files, types: ['text/plain', 'text/html'], getData } });
}

const tiles = () => screen.queryAllByTestId('composer-attachment-tile').map((tile) => tile.textContent);
const undo = (field: HTMLElement) => pressKey(field, 'z', { metaKey: true });

beforeEach(() => {
  setFieldMode('textarea');
  useDraftContent.setState({ byThread: {} });
});
afterEach(() => setFieldMode('textarea'));

it.each([
  ['600 characters: left to the field', 600, [], true, []],
  ['601 characters: one file of the plain text', 601, [], false, [/^txtpasted-text-\d+\.txtAdd a note$/]],
  ['text beside a file: only the file', 601, [new File(['image'], 'image.png')], false, [/^pngimage\.png/]],
  ['15 MB: refused', 15 * 1024 * 1024, [], false, []],
])('%s', async (_case, length, files, leftToField, expected) => {
  render(<Harness />);
  const field = (await findField()) as HTMLTextAreaElement;
  typeInto(field, DRAFT);
  field.setSelectionRange(1, 4);

  expect(paste(field, 'x'.repeat(length), files)).toBe(leftToField);

  await settle();
  await waitFor(() => expect(tiles()).toEqual(expected.map((tile) => expect.stringMatching(tile))));
  expect(field).toHaveValue(DRAFT);
  expect([field.selectionStart, field.selectionEnd]).toEqual([1, 4]);
});

describe.each(FIELD_MODES)('undo (%s)', (mode) => {
  it('takes back the tile, or the text the tile and its note were inserted as, and keeps the draft', async () => {
    setFieldMode(mode);
    render(<Harness />);
    const field = await findField();
    typeInto(field, DRAFT);

    paste(field, LONG);
    await screen.findByTestId('composer-note-add');
    undo(field);
    await waitFor(() => expect(tiles()).toEqual([]));
    expect(fieldText(field)).toBe(DRAFT);

    paste(field, LONG);
    fireEvent.click(await screen.findByTestId('composer-note-add'));
    fireEvent.change(await screen.findByTestId('composer-note-input'), { target: { value: 'check the end' } });
    fireEvent.click(await screen.findByTestId('composer-attachment-preview'));
    fireEvent.click(await screen.findByTestId('pasted-text-insert'));
    await waitFor(() => expect(fieldText(field)).toBe(`${DRAFT}\n${LONG}\n\ncheck the end`));
    expect(tiles()).toEqual([]);
    expect(Object.values(useDraftContent.getState().byThread).flat()).toEqual([]);
    undo(field);
    await waitFor(() => expect(tiles()).toEqual([expect.stringMatching(/^txtpasted-text-\d+\.txtcheck the end$/)]));
    expect(screen.queryByTestId('composer-left-note')).toBeNull();
    await waitFor(() => expect(fieldText(field)).toBe(DRAFT));
  });
});

it.each([
  ['sending', (field: HTMLElement) => pressKey(field, 'Enter')],
  ['removing', () => fireEvent.click(screen.getByRole('button', { name: /^Remove pasted-text/ }))],
])('leaves undo to the field after %s the only tile', async (_action, drop) => {
  render(<Harness onNew={vi.fn()} />);
  const field = await findField();
  paste(field, LONG);
  await screen.findByTestId('composer-note-add');

  act(() => void drop(field));
  await waitFor(() => expect(tiles()).toEqual([]));

  expect(undo(field).defaultPrevented).toBe(false);
});

it.each(FIELD_MODES)(
  'an answer copied in another session becomes a card that names it, and undo takes it back (%s)',
  async (mode) => {
    setFieldMode(mode);
    render(<Harness />);
    const field = await findField();
    typeInto(field, DRAFT);
    const answer = 'Refunds show up a day late.\n\nThe bank sends its file at 6:00.';
    rememberCopy({ text: answer, chatId: 'chat-2', title: 'Why refunds show up late', messageId: 'a1' });

    expect(paste(field, answer.replace('\n\n', '\n'))).toBe(false);
    const card = await screen.findByTestId('composer-quote-card');
    expect(card).toHaveTextContent('“Refunds show up a day late. The bank sends its file at 6:00.”From “Why refunds');
    expect(fieldText(field)).toBe(DRAFT);

    undo(field);
    await waitFor(() => expect(screen.queryByTestId('composer-quote-card')).toBeNull());
    expect(fieldText(field)).toBe(DRAFT);

    pressKey(field, 'v', { metaKey: true, shiftKey: true });
    paste(field, answer);
    expect(screen.queryByTestId('composer-quote-card')).toBeNull();
  },
);
