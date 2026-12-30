import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { getExternalFile } from '@/lib/api/files';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { onSurfaceIntent } from '@/store/surface-intents';
import { MarkdownPreview } from '../MarkdownPreview';

vi.mock('@/lib/api/files', async (original) => ({ ...(await original<object>()), getExternalFile: vi.fn() }));

describe('MarkdownPreview', () => {
  it('renders markdown as selectable HTML', () => {
    render(
      <MarkdownPreview
        path="docs/guide.md"
        value={'# Title\n\nSome **bold** text, run `pnpm test`.\n\n- one\n- two\n'}
      />,
    );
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
    render(<MarkdownPreview path="docs/guide.md" value={'```javascript\nconst x = 1\n```'} />);
    await waitFor(() => {
      expect(document.querySelector('span[style*="color"]')).not.toBeNull();
    });
  });

  it('renders a fence in an unknown language as plain, unhighlighted code', async () => {
    render(<MarkdownPreview path="docs/guide.md" value={'```unknownlang\nsome code\n```'} />);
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
      <MarkdownPreview path="docs/guide.md" value={'Before\n\n```\nfoo  bar\n  indented\n```\n'} notes={notes} />,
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

describe('MarkdownPreview targets', () => {
  const preview = (value: string) =>
    render(<MarkdownPreview path="docs/guide.md" value={value} />, { wrapper: TooltipProvider });

  it('opens a link to another file from the folder of the previewed one', () => {
    const intents = vi.fn();
    onTestFinished(onSurfaceIntent(intents));
    preview('[Architecture](../ARCHITECTURE.md) and [Setup](setup.md#install)');
    fireEvent.click(screen.getByText('Architecture'));
    fireEvent.click(screen.getByText('Setup'));
    expect(intents.mock.calls).toEqual([
      [{ type: 'open-file', path: 'ARCHITECTURE.md' }],
      [{ type: 'open-file', path: 'docs/setup.md' }],
    ]);
  });

  it('scrolls to the heading or footnote an anchor names', () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    preview(
      '[First](#install--run) [Second](#install--run-1) and a note[^1]\n\n' +
        '## Install & run\n\n## Install & run\n\n[^1]: The note',
    );
    fireEvent.click(screen.getByText('First'));
    fireEvent.click(screen.getByText('Second'));
    fireEvent.click(screen.getByText('1'));
    const headings = screen.getAllByRole('heading', { name: 'Install & run' });
    const targets = [...headings, screen.getByText(/The note/).closest('li')];
    expect(scroll.mock.contexts.map((target) => targets.indexOf(target as HTMLElement))).toEqual([0, 1, 2]);
  });

  it('shows an image from the folder of the previewed file, and zooms it without opening its link', async () => {
    const intents = vi.fn();
    onTestFinished(onSurfaceIntent(intents));
    vi.mocked(getExternalFile).mockResolvedValue('AAAA');
    useActiveBasesStore.getState().setActiveBases({ projectPath: '/repo' }, null);
    onTestFinished(() => useActiveBasesStore.getState().setActiveBases({}, null));
    preview('[![Screenshot](my%20shot.png)](setup.md)');
    expect(await screen.findByAltText('Screenshot')).toHaveAttribute('src', 'data:image/png;base64,AAAA');
    expect(getExternalFile).toHaveBeenCalledExactlyOnceWith(0, '/repo/docs/my shot.png', 'base64');
    fireEvent.click(screen.getByTestId('chat-image-zoom-trigger'));
    fireEvent.click(screen.getByTestId('chat-image-zoom-image'));
    expect(screen.queryByTestId('chat-image-zoom-dialog')).toBeNull();
    expect(intents).not.toHaveBeenCalled();
  });
});
