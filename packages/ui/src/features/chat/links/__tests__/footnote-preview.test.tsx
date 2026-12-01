import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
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
  fireEvent.focus(marker);
  expect(screen.getByRole('tooltip', { name: 'Footnote 1' })).toHaveTextContent('Cache expires in a minute.');
  fireEvent.keyDown(marker, { key: 'Escape' });
  expect(screen.queryByRole('tooltip')).toBeNull();
});
