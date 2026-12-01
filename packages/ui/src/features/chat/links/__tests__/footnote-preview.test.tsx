import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { FootnoteLink } from '../FootnoteLink';

it('describes the note in its own reply on focus and dismisses on Escape', () => {
  render(
    <div className="aui-md">
      <FootnoteLink href="#note" data-footnote-ref="">
        1
      </FootnoteLink>
      <ol>
        <li id="note">
          Cache expires in a minute.{' '}
          <a data-footnote-backref="" href="#ref">
            ↩
          </a>
        </li>
      </ol>
    </div>,
  );
  const marker = screen.getByRole('link', { name: '1' });
  expect(marker).toHaveAccessibleDescription('Cache expires in a minute.');
  fireEvent.focus(marker);
  expect(screen.getByRole('tooltip', { name: 'Footnote 1' })).toHaveTextContent('Cache expires in a minute.');
  fireEvent.keyDown(marker, { key: 'Escape' });
  expect(screen.queryByRole('tooltip')).toBeNull();
});

it('keeps the preview dismissed when Escape precedes the hover timer', () => {
  vi.useFakeTimers();
  try {
    render(
      <div className="aui-md">
        <FootnoteLink href="#note" data-footnote-ref="">
          1
        </FootnoteLink>
        <p id="note">Note text.</p>
      </div>,
    );
    const marker = screen.getByRole('link');
    fireEvent.pointerEnter(marker);
    fireEvent.focus(marker);
    expect(screen.getByRole('tooltip')).toBeInTheDocument();
    fireEvent.keyDown(marker, { key: 'Escape' });
    act(() => vi.advanceTimersByTime(250));
    expect(screen.queryByRole('tooltip')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

function streamingReply(note?: string) {
  return (
    <div className="aui-md">
      <FootnoteLink href="#note" data-footnote-ref="">
        1
      </FootnoteLink>
      {note && <p id="note">{note}</p>}
    </div>
  );
}

it('describes a note that arrives after its marker, before focus', async () => {
  const { rerender } = render(streamingReply());
  const marker = screen.getByRole('link');
  expect(marker).toHaveAccessibleDescription('Footnote unavailable');
  rerender(streamingReply('The rest of the reply arrived.'));
  await waitFor(() => expect(marker).toHaveAccessibleDescription('The rest of the reply arrived.'));
});
