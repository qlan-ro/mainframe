import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { fireEvent } from '@testing-library/react';
import { SnippetBlock } from '../code-snippet';

function lines(n: number): string[] {
  return Array.from({ length: n }, (_, i) => `line ${i + 1}`);
}

describe('SnippetBlock — short snippet (<= 7 lines): no clamp', () => {
  it('renders all lines with no toggle button', () => {
    render(<SnippetBlock id="a" lines={lines(7)} start={1} />);
    expect(screen.getByText('line 1')).toBeInTheDocument();
    expect(screen.getByText('line 7')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-user-snippet-expand-a')).not.toBeInTheDocument();
  });
});

describe('SnippetBlock — long snippet (> 7 lines): clamp + toggle', () => {
  it('renders the "Show all N lines" toggle with the correct count', () => {
    render(<SnippetBlock id="a" lines={lines(12)} start={1} />);
    expect(screen.getByTestId('chat-user-snippet-expand-a')).toHaveTextContent('Show all 12 lines');
  });

  it('caps the content at the seven-line preview, with one more line for the fade', () => {
    render(<SnippetBlock id="a" lines={lines(12)} start={1} />);
    const scrollArea = screen.getByTestId('chat-user-snippet-scroll-a');
    expect(scrollArea.querySelectorAll('[data-slot=code-block-line]')).toHaveLength(8);
    expect(scrollArea).toHaveClass('max-h-[calc(7lh+0.375rem)]', 'overflow-y-hidden', 'scroll-fade-y');
  });

  it('clamps an eight-line snippet too', () => {
    render(<SnippetBlock id="a" lines={lines(8)} start={1} />);
    expect(screen.getByTestId('chat-user-snippet-expand-a')).toHaveTextContent('Show all 8 lines');
  });

  it('raises the cap when expanded and flips the toggle to "Show less"', () => {
    render(<SnippetBlock id="a" lines={lines(12)} start={1} />);
    fireEvent.click(screen.getByTestId('chat-user-snippet-expand-a'));
    const scrollArea = screen.getByTestId('chat-user-snippet-scroll-a');
    expect(scrollArea).toHaveClass('max-h-96');
    expect(scrollArea.querySelectorAll('[data-slot=code-block-line]')).toHaveLength(12);
    const toggle = screen.getByTestId('chat-user-snippet-expand-a');
    expect(toggle).toHaveTextContent('Show less');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });

  it('numbers from the comment’s first line and titles the block with its range', () => {
    render(<SnippetBlock id="a" lines={lines(3)} start={42} end={44} />);
    expect(screen.getByTestId('chat-user-snippet-scroll-a').style.counterReset).toBe('line 41');
    expect(screen.getByTestId('chat-user-snippet-a').querySelector('[data-slot=code-block-title]')).toHaveTextContent(
      'L42–44',
    );
  });

  it('names the file’s language and wraps on demand, as a file body does', () => {
    render(<SnippetBlock id="a" lines={lines(3)} start={42} path="src/total.ts" />);
    expect(screen.getByTestId('chat-user-snippet-language-a')).toHaveTextContent('ts');
    const wrap = screen.getByTestId('chat-user-snippet-wrap-a');
    expect(screen.getByTestId('chat-user-snippet-scroll-a')).not.toHaveAttribute('data-wrap');
    fireEvent.click(wrap);
    expect(wrap).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('chat-user-snippet-scroll-a')).toHaveAttribute('data-wrap', 'true');
  });

  it('still renders every line once expanded', () => {
    render(<SnippetBlock id="a" lines={lines(12)} start={1} />);
    fireEvent.click(screen.getByTestId('chat-user-snippet-expand-a'));
    expect(screen.getByText('line 12')).toBeInTheDocument();
  });

  it('round-trips expand → collapse: the toggle persists and re-clamps the scroll container', () => {
    render(<SnippetBlock id="a" lines={lines(12)} start={1} />);
    const toggle = screen.getByTestId('chat-user-snippet-expand-a');

    fireEvent.click(toggle);
    expect(screen.getByTestId('chat-user-snippet-expand-a')).toHaveTextContent('Show less');

    fireEvent.click(screen.getByTestId('chat-user-snippet-expand-a'));
    const toggleAfterCollapse = screen.getByTestId('chat-user-snippet-expand-a');
    expect(toggleAfterCollapse).toBe(toggle);
    expect(toggleAfterCollapse).toHaveTextContent('Show all 12 lines');
    const scrollArea = screen.getByTestId('chat-user-snippet-scroll-a');
    expect(scrollArea.querySelectorAll('[data-slot=code-block-line]')).toHaveLength(8);
    expect(scrollArea).toHaveClass('max-h-[calc(7lh+0.375rem)]');
  });
});

describe('SnippetBlock — multiple instances: unique testids keyed by id', () => {
  it('does not collide when two long snippets render in the same tree', () => {
    render(
      <>
        <SnippetBlock id="first" lines={lines(12)} start={1} />
        <SnippetBlock id="second" lines={lines(12)} start={1} />
      </>,
    );
    expect(screen.getByTestId('chat-user-snippet-scroll-first')).toBeInTheDocument();
    expect(screen.getByTestId('chat-user-snippet-scroll-second')).toBeInTheDocument();
    expect(screen.getByTestId('chat-user-snippet-expand-first')).toBeInTheDocument();
    expect(screen.getByTestId('chat-user-snippet-expand-second')).toBeInTheDocument();
  });
});
