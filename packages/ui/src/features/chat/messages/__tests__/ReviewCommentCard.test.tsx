/** A diff review's card: the file, and each comment with its numbered snippet. */
import { describe, it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ReviewComment } from '@qlan-ro/mainframe-client-core/transcript/view-model/parse-review-comment';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ReviewCommentCard } from '../ReviewCommentCard';

const lines = (count: number) => Array.from({ length: count }, (_, i) => `line ${i + 1}`).join('\n');
const show = (...comments: ReviewComment['comments']) =>
  render(<ReviewCommentCard review={{ file: '/Users/x/app/globals.css', comments }} />, { wrapper: TooltipProvider });

describe('ReviewCommentCard', () => {
  it('names the file and draws a comment’s range, numbered code, language and body', async () => {
    show({ start: 42, end: 44, code: 'a {\n  top: 0;\n}', body: 'too bright' });
    expect(screen.queryByText(/ comments$/)).toBeNull();
    // En dash, not a hyphen.
    expect(screen.getByText('L42–44')).toHaveAttribute('data-slot', 'code-block-title');
    const code = screen.getByTestId('chat-user-snippet-scroll-L42-44-0');
    expect(code).toHaveTextContent('top: 0;');
    expect(code.style.counterReset).toBe('line 41');
    expect(screen.getByTestId('chat-user-snippet-language-L42-44-0')).toHaveTextContent('css');
    expect(screen.getByText('too bright')).toBeInTheDocument();

    const wrap = screen.getByTestId('chat-user-snippet-wrap-L42-44-0');
    expect(code).not.toHaveAttribute('data-wrap');
    fireEvent.click(wrap);
    expect(wrap).toHaveAttribute('aria-pressed', 'true');
    expect(code).toHaveAttribute('data-wrap', 'true');

    await userEvent.hover(screen.getByText('globals.css'));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('/Users/x/app/globals.css');
  });

  it('counts several comments and keeps their snippets apart; one without code has none', () => {
    show(
      { start: 1, code: lines(10), body: 'first' },
      { start: 1, code: lines(10), body: 'second' },
      { start: 7, code: '', body: 'just a note' },
    );
    expect(screen.getByText('3 comments')).toBeInTheDocument();
    const [first, second, ...rest] = screen.getAllByTestId(/^chat-user-snippet-expand-/);
    expect(rest).toEqual([]);
    expect(first!.dataset.testid).not.toBe(second!.dataset.testid);
    const note = screen.getByTestId('chat-user-review-comment-L7');
    expect(note.textContent).toBe('L7just a note');
    expect(note.querySelector('[data-slot=code-block-line]')).toBeNull();
  });

  it('draws a snippet of up to seven lines whole', () => {
    show({ start: 1, code: lines(7), body: 'short' });
    expect(document.querySelectorAll('[data-slot=code-block-line]')).toHaveLength(7);
    expect(screen.queryByTestId(/^chat-user-snippet-expand-/)).toBeNull();
  });

  it.each([8, 12])('clamps a snippet of %i lines to seven, and expands and collapses it', (count) => {
    show({ start: 1, code: lines(count), body: 'long' });
    const toggle = screen.getByTestId('chat-user-snippet-expand-L1-1-0');
    const scroll = screen.getByTestId('chat-user-snippet-scroll-L1-1-0');
    const drawn = () => scroll.querySelectorAll('[data-slot=code-block-line]').length;
    const expectClamped = () => {
      expect(toggle).toHaveTextContent(`Show all ${count} lines`);
      // One line more than the seven that fit, for the fade.
      expect(drawn()).toBe(8);
      expect(scroll).toHaveClass('max-h-[calc(7lh+0.375rem)]', 'overflow-y-hidden', 'scroll-fade-y');
    };
    expectClamped();
    fireEvent.click(toggle);
    expect(toggle).toHaveTextContent('Show less');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(drawn()).toBe(count);
    expect(scroll).toHaveClass('max-h-96');
    fireEvent.click(toggle);
    expectClamped();
  });
});
