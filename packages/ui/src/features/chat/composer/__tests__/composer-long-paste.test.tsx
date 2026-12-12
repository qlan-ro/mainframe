/** A long paste becomes a file tile and leaves the draft alone; undo takes it back (C14). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Harness, settle } from './composer-field-harness';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useComposerSegments } from '../segments/segment-store';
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
  useComposerSegments.setState({ byThread: {} });
});
afterEach(() => setFieldMode('textarea'));

it.each([
  ['600 characters: left to the field', 600, [], true, []],
  ['601 characters: one file of the plain text', 601, [], false, [/^txtpasted-text-\d+\.txt0\.6 KB/]],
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

it('converts a paste into a quoted segment too, unless ⌘⇧V asked for plain text', async () => {
  const committed = [{ id: 's1', quote: 'old', text: 'note' }];
  useComposerSegments.setState({ byThread: { 'thread-1': { committed, liveQuote: null } } });
  render(<Harness />);
  const segment = await findField('composer-segment-input');

  fireEvent.keyDown(segment, { key: 'V', metaKey: true, shiftKey: true });
  expect(paste(segment, LONG)).toBe(true);
  await settle();
  expect(tiles()).toEqual([]);

  fireEvent.keyUp(segment, { key: 'V' });
  expect(paste(segment, LONG)).toBe(false);
  await waitFor(() => expect(tiles()).toHaveLength(1));
});

describe.each(FIELD_MODES)('undo (%s)', (mode) => {
  it('takes back the tile, or the text the tile was inserted as, and keeps the draft', async () => {
    setFieldMode(mode);
    render(<Harness />);
    const field = await findField();
    typeInto(field, DRAFT);

    paste(field, LONG);
    await screen.findByTestId('composer-attachment-preview');
    undo(field);
    await waitFor(() => expect(tiles()).toEqual([]));
    expect(fieldText(field)).toBe(DRAFT);

    paste(field, LONG);
    fireEvent.click(await screen.findByTestId('composer-attachment-preview'));
    fireEvent.click(await screen.findByTestId('pasted-text-insert'));
    await waitFor(() => expect(fieldText(field)).toBe(`${DRAFT}\n${LONG}`));
    expect(tiles()).toEqual([]);
    undo(field);
    await screen.findByTestId('composer-attachment-preview');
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
  await screen.findByTestId('composer-attachment-preview');

  act(() => void drop(field));
  await waitFor(() => expect(tiles()).toEqual([]));

  expect(undo(field).defaultPrevented).toBe(false);
});
