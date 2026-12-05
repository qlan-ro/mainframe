/**
 * MarkdownPreview — text-selection opt-in.
 *
 * The app shell sets `user-select: none` on <body> (native-desktop feel) and
 * re-enables selection only for a whitelist of content selectors in
 * `styles/app.css`. The preview opts in via the `mf-editor-selectable`
 * class; if that class is dropped from the wrapper, prose in the preview
 * becomes unselectable (can't copy/paste). The CSS-whitelist half lives in
 * MarkdownPreview.css.test.ts — it needs node:fs, which jsdom-environment
 * suites cannot import ("No such built-in module: node:").
 */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { MarkdownPreview } from '../MarkdownPreview';

describe('MarkdownPreview — selection opt-in', () => {
  it('renders the wrapper with the mf-editor-selectable class', () => {
    const { getByTestId } = render(<MarkdownPreview value="# Hello\n\nSome copyable text." />);
    expect(getByTestId('markdown-preview').classList.contains('mf-editor-selectable')).toBe(true);
  });
});

describe('MarkdownPreview — fences', () => {
  const notes = {
    model: { notes: [], addNote: () => 'comment-x' },
    openNoteId: null,
    openNote: () => {},
    handleSendOne: async () => {},
  } as unknown as NonNullable<Parameters<typeof MarkdownPreview>[0]['notes']>;

  it('draws a fence with no language as a Code Block, keeping its spacing and the note affordance', () => {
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

  it('keeps inline code as the chip', () => {
    const { container, queryByTestId } = render(<MarkdownPreview value="Run `pnpm test` now." />);
    expect(queryByTestId('chat-code-block')).toBeNull();
    expect(container.querySelector('p code')).toHaveTextContent('pnpm test');
  });
});
