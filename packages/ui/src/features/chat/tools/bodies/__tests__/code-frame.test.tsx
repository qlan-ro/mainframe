import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { terminalLine } from '@/lib/terminal-lines';
import { CodeBody } from '../CodeBody';
import { DiffBody } from '../DiffBody';
import { TerminalBody } from '../TerminalBody';
import { plainLines, type CodeLine } from '../code-lines';

vi.mock('@/lib/terminal-lines', async (original) => {
  const actual = await original<typeof import('@/lib/terminal-lines')>();
  return { ...actual, terminalLine: vi.fn(actual.terminalLine) };
});
vi.mock('../../chat-tool-context', () => ({
  useOpenFile: () => ({ openFile: files.openFile, revealFile: files.revealFile, openDiff: vi.fn() }),
}));
const { files } = vi.hoisted(() => ({ files: { openFile: vi.fn(), revealFile: vi.fn() } }));
const writeText = vi.fn().mockResolvedValue(undefined);
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(navigator, { clipboard: { writeText } });
});

const fromLine = (start: number, ...texts: string[]): CodeLine[] =>
  texts.map((text, index) => ({ number: start + index, text }));

describe('a read in Code Block', () => {
  it('heads the block with the file, its language, wrap, Open in editor and Copy', async () => {
    render(
      <CodeBody id="r" path="src/total.ts" lines={fromLine(41, 'const count = 2;', 'return count;')} testId="read" />,
    );
    expect(screen.getByTestId('read').querySelector('[data-slot=code-block-title]')).toHaveTextContent('src/total.ts');
    expect(screen.getByTestId('read-language')).toHaveTextContent('ts');

    const open = screen.getByTestId('read-open');
    expect(open).toHaveAttribute('data-transcript-desktop-action');
    expect(screen.getByRole('button', { name: 'Copy' })).not.toHaveAttribute('data-transcript-desktop-action');
    fireEvent.click(open);
    expect(files.openFile).toHaveBeenCalledWith('src/total.ts', { line: 40, character: 0 });
    expect(files.revealFile).toHaveBeenCalledWith('src/total.ts');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    });
    expect(writeText).toHaveBeenCalledWith('const count = 2;\nreturn count;');

    const wrap = screen.getByRole('button', { name: 'Wrap lines' });
    expect(wrap).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(wrap);
    expect(wrap).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('read').querySelector('pre')).toHaveAttribute('data-wrap', 'true');
  });

  it('numbers lines from the file’s own line with startLine', () => {
    render(<CodeBody id="r" path="a.ts" lines={fromLine(41, 'a', 'b')} testId="read" />);
    expect(screen.getByTestId('read').querySelector('pre')!.style.counterReset).toBe('line 40');
  });

  it('highlights every token kind of the file’s language, not only control keywords', async () => {
    render(<CodeBody id="r" path="a.ts" lines={fromLine(1, 'const total = 2;', '// done')} testId="read" />);
    await waitFor(() => {
      const coloured = [...screen.getByTestId('read').querySelectorAll<HTMLElement>('span[style*="color"]')];
      expect(coloured.find((span) => span.textContent === 'const')?.style.color).toBe('var(--mf-code-kw)');
      expect(coloured.find((span) => span.textContent === '2')?.style.color).toBe('var(--mf-code-num)');
      expect(coloured.find((span) => span.textContent?.includes('done'))?.style.fontStyle).toBe('italic');
    });
  });

  it('caps a long file with Show More and raises the cap when expanded', () => {
    const lines = plainLines(Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\n'));
    render(<CodeBody id="long" path="a.txt" lines={lines} testId="read" />);
    const pre = screen.getByTestId('read').querySelector('pre')!;
    const button = screen.getByRole('button', { name: 'Show all 30 lines' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveAttribute('aria-controls', pre.id);
    expect(pre.className).toContain('max-h-[calc(12lh+0.375rem)]');
    expect(pre.querySelectorAll('[data-slot=code-block-line]')).toHaveLength(13);

    fireEvent.click(button);
    expect(screen.getByRole('button', { name: 'Show less' })).toHaveAttribute('aria-expanded', 'true');
    expect(pre.className).toContain('max-h-96');
    expect(pre.querySelectorAll('[data-slot=code-block-line]')).toHaveLength(30);
  });

  it('leaves what a read printed after the file unnumbered', () => {
    render(<CodeBody id="r" path="a.ts" lines={[{ number: 1, text: 'a' }, { text: 'note' }]} testId="read" />);
    const lines = screen.getByTestId('read').querySelectorAll('[data-slot=code-block-line]');
    expect(lines[0]).not.toHaveAttribute('data-unnumbered');
    expect(lines[1]).toHaveAttribute('data-unnumbered', 'true');
  });
});

describe('an edit in Code Block', () => {
  const hunks = [
    {
      oldStart: 41,
      oldLines: 2,
      newStart: 41,
      newLines: 2,
      lines: ['-const count = 1;', '+const count = 2;', ' const total = count * 3;'],
    },
    { oldStart: 90, oldLines: 1, newStart: 90, newLines: 1, lines: [' return total;'] },
  ];

  it('opens the change in the diff editor, and copies it as a patch', async () => {
    const openDiff = vi.fn();
    render(<DiffBody id="d" hunks={hunks} path="a.ts" onOpenDiff={openDiff} testId="diff" />);
    const open = screen.getByTestId('diff-open-diff');
    expect(open).toHaveAttribute('data-transcript-desktop-action');
    fireEvent.click(open);
    expect(openDiff).toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    });
    expect(writeText).toHaveBeenCalledWith(
      '-const count = 1;\n+const count = 2;\n const total = count * 3;\n return total;',
    );
  });

  it('marks a break between hunks with an unnumbered line', () => {
    render(<DiffBody id="d" hunks={hunks} path="a.ts" testId="diff" />);
    const lines = [...screen.getByTestId('diff').querySelectorAll<HTMLElement>('[data-slot=code-block-line]')];
    expect(lines.map((line) => line.dataset.unnumbered ?? line.style.counterSet)).toEqual([
      'line 41',
      'line 41',
      'line 42',
      'true',
      'line 90',
    ]);
  });
  it('highlights the removed and the added side each on its own', async () => {
    // A removed `/*` opens a comment only on the old side; the new side reads on as code.
    const sides = [
      { oldStart: 1, oldLines: 2, newStart: 1, newLines: 2, lines: ['-/* old', '+const a = 1;', ' const b = 2;'] },
    ];
    render(<DiffBody id="sides" hunks={sides} path="a.ts" testId="sides" />);
    await waitFor(() => {
      const rows = [...screen.getByTestId('sides').querySelectorAll<HTMLElement>('[data-slot=code-block-line]')];
      const keyword = (row: HTMLElement) =>
        [...row.querySelectorAll<HTMLElement>('span[style*="color"]')].find((span) => span.textContent === 'const');
      expect(rows[0]!.querySelector<HTMLElement>('span[style*="color"]')?.style.color).toBe('var(--mf-code-cmt)');
      expect(keyword(rows[1]!)?.style.color).toBe('var(--mf-code-kw)');
      expect(keyword(rows[2]!)?.style.color).toBe('var(--mf-code-kw)');
    });
  });

  it('starts each hunk from a fresh grammar state', async () => {
    const apart = [
      { oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: [' /* the file goes on'] },
      { oldStart: 90, oldLines: 1, newStart: 90, newLines: 1, lines: [' const c = 3;'] },
    ];
    render(<DiffBody id="apart" hunks={apart} path="a.ts" testId="apart" />);
    await waitFor(() => {
      const rows = [...screen.getByTestId('apart').querySelectorAll<HTMLElement>('[data-slot=code-block-line]')];
      const last = rows[rows.length - 1]!;
      const keyword = [...last.querySelectorAll<HTMLElement>('span[style*="color"]')].find(
        (span) => span.textContent === 'const',
      );
      expect(keyword?.style.color).toBe('var(--mf-code-kw)');
    });
  });
});

describe('a terminal in Code Block', () => {
  it('colours only the lines that arrived since the last chunk while a command streams', async () => {
    const { rerender } = render(<TerminalBody id="t" command="pnpm test" output={'one\ntwo\n'} />);
    await waitFor(() => expect(terminalLine).toHaveBeenCalledWith('two'));
    vi.mocked(terminalLine).mockClear();

    rerender(<TerminalBody id="t" command="pnpm test" output={'one\ntwo\nthree\nfou'} />);
    const coloured = vi.mocked(terminalLine).mock.calls.map(([line]) => line);
    // 'two' was the line still being written; 'one' was done and keeps its nodes.
    expect(coloured).not.toContain('one');
    expect(coloured).toEqual(expect.arrayContaining(['two', 'three', 'fou']));
    expect(screen.getByTestId('chat-bash-output').textContent).toBe('$ pnpm testonetwothreefou');
  });

  it('wraps by default, as the docs put output in a Trace, and copies the output', async () => {
    render(<TerminalBody id="t2" command="ls" output={'a.ts\n'} />);
    expect(screen.getByTestId('chat-bash-output')).toHaveAttribute('data-wrap', 'true');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    });
    expect(writeText).toHaveBeenCalledWith('a.ts');
  });
  it('keeps a trailing blank row, once, in the rows and in Copy', async () => {
    render(<TerminalBody id="t3" output={'first\n\n'} />);
    const rows = [...screen.getByTestId('chat-bash-output').querySelectorAll('[data-slot=code-block-line]')];
    expect(rows.map((row) => row.textContent)).toEqual(['first', '\n']);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    });
    expect(writeText).toHaveBeenCalledWith('first\n');
  });
});
