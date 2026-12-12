import { act, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MarkdownPreview } from '../MarkdownPreview';

describe('MarkdownPreview', () => {
  it('renders markdown as selectable HTML', () => {
    render(<MarkdownPreview value={'# Title\n\nSome **bold** text, run `pnpm test`.\n\n- one\n- two\n'} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Title');
    expect(screen.getByText('bold').tagName).toBe('STRONG');
    // Inline code stays an inline chip in its paragraph, not a Code Block.
    expect(screen.getByText('pnpm test').closest('p')).not.toBeNull();
    expect(screen.getByText('pnpm test').tagName).toBe('CODE');
    expect(screen.queryByTestId('chat-code-block')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    // body is user-select: none; without this class the preview prose cannot be copied.
    expect(screen.getByTestId('markdown-preview').classList.contains('mf-editor-selectable')).toBe(true);
  });

  it('swaps in highlighted spans after the highlighter resolves', async () => {
    render(<MarkdownPreview value={'```javascript\nconst x = 1\n```'} />);
    await waitFor(() => {
      expect(document.querySelector('span[style*="color"]')).not.toBeNull();
    });
  });

  it('renders a fence in an unknown language as plain, unhighlighted code', async () => {
    render(<MarkdownPreview value={'```unknownlang\nsome code\n```'} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByTestId('chat-code-block')).toHaveTextContent('some code');
    expect(document.querySelector('span[style*="color"]')).toBeNull();
  });

  it('draws a fence with no language as a Code Block, keeping its spacing and the note affordance', () => {
    const notes = {
      model: { notes: [], addNote: () => 'comment-x' },
      openNoteId: null,
      openNote: () => {},
      handleSendOne: async () => {},
    } as unknown as NonNullable<Parameters<typeof MarkdownPreview>[0]['notes']>;
    const { getByTestId, container } = render(
      <MarkdownPreview value={'Before\n\n```\nfoo  bar\n  indented\n```\n'} notes={notes} />,
    );
    const block = getByTestId('chat-code-block');
    expect(block.querySelector('[data-slot=code-block-title]')).toHaveTextContent('text');
    expect(block.querySelector('[data-slot=code-block-copy-button]')).not.toBeNull();
    const lines = [...block.querySelectorAll('[data-slot=code-block-line]')].map((line) => line.textContent);
    expect(lines).toEqual(['foo  bar', '  indented']);
    expect(block.closest('[data-md-block]')).not.toBeNull();
    expect(container.querySelectorAll('code.font-mono.text-xs')).toHaveLength(0);
  });
});
