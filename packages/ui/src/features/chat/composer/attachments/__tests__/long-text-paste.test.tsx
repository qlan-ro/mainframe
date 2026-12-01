import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useLongTextPaste } from '../use-long-text-paste';

const addAttachment = vi.fn<(file: File) => Promise<void>>();

vi.mock('@assistant-ui/react', () => ({
  useAui: () => ({
    composer: { addAttachment },
    thread: { getState: () => ({ capabilities: { attachments: true } }) },
  }),
}));

function Field({ segment = false }: { segment?: boolean }) {
  return (
    <form {...useLongTextPaste()}>
      <textarea
        aria-label="Draft"
        data-mf-composer-input={segment ? undefined : ''}
        data-testid={segment ? 'composer-segment-input' : undefined}
        defaultValue="Existing draft"
      />
    </form>
  );
}

function clipboard(length: number, files: File[] = []) {
  return { files, types: ['text/plain'], getData: () => 'x'.repeat(length) };
}

beforeEach(() => addAttachment.mockReset().mockResolvedValue(undefined));

describe('long text paste', () => {
  it('lets 600 characters pass and makes one file at 601 without touching the selection', () => {
    render(<Field />);
    const field = screen.getByRole<HTMLTextAreaElement>('textbox');
    field.setSelectionRange(1, 4);
    expect(fireEvent.paste(field, { clipboardData: clipboard(600) })).toBe(true);
    expect(addAttachment).not.toHaveBeenCalled();
    expect(fireEvent.paste(field, { clipboardData: clipboard(601) })).toBe(false);
    expect(addAttachment).toHaveBeenCalledTimes(1);
    const file = addAttachment.mock.calls[0]![0];
    expect(file.name).toMatch(/^pasted-text-\d+\.txt$/);
    expect(file.size).toBe(601);
    expect(field).toHaveValue('Existing draft');
    expect([field.selectionStart, field.selectionEnd]).toEqual([1, 4]);
  });

  it('leaves mixed file and text clipboards to the existing file handler', () => {
    render(<Field />);
    expect(
      fireEvent.paste(screen.getByRole('textbox'), {
        clipboardData: clipboard(601, [new File(['image'], 'image.png')]),
      }),
    ).toBe(true);
    expect(addAttachment).not.toHaveBeenCalled();
  });

  it('converts segment pastes and lets the plain-text shortcut bypass conversion', () => {
    render(<Field segment />);
    const field = screen.getByRole('textbox');
    fireEvent.keyDown(field, { key: 'V', metaKey: true, shiftKey: true });
    expect(fireEvent.paste(field, { clipboardData: clipboard(601) })).toBe(true);
    expect(addAttachment).not.toHaveBeenCalled();
    fireEvent.keyUp(field, { key: 'V' });
    expect(fireEvent.paste(field, { clipboardData: clipboard(601) })).toBe(false);
    expect(addAttachment).toHaveBeenCalledTimes(1);
  });
});
