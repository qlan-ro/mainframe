import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Harness } from './composer-field-harness';
import { FIELD_MODES, fieldText, findField, pressKey, setFieldMode, typeInto } from './composer-field-driver';

const pastedText = 'pasted content '.repeat(50);

async function pasteIntoDraft(mode: (typeof FIELD_MODES)[number]) {
  setFieldMode(mode);
  render(<Harness />);
  const field = await findField();
  typeInto(field, 'Existing draft');
  fireEvent.paste(field, {
    clipboardData: { files: [], types: ['text/plain'], getData: () => pastedText },
  });
  const tile = await screen.findByTestId('composer-attachment-preview');
  return { field, tile };
}

describe.each(FIELD_MODES)('paste undo (%s)', (mode) => {
  afterEach(() => setFieldMode('textarea'));

  it('undoes a pasted tile without changing the draft', async () => {
    const { field } = await pasteIntoDraft(mode);
    pressKey(field, 'z', { metaKey: true });
    await waitFor(() => expect(screen.queryByTestId('composer-attachment-preview')).toBeNull());
    expect(fieldText(field)).toBe('Existing draft');
  });

  it('restores the tile and draft when undoing Insert as text', async () => {
    const { field, tile } = await pasteIntoDraft(mode);
    fireEvent.click(tile);
    fireEvent.click(await screen.findByTestId('pasted-text-insert'));
    await waitFor(() => expect(fieldText(field)).toBe(`Existing draft\n${pastedText}`));
    pressKey(field, 'z', { metaKey: true });
    await screen.findByTestId('composer-attachment-preview');
    await waitFor(() => expect(fieldText(field)).toBe('Existing draft'));
  });
});
