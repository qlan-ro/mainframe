import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useDraftContent } from '../../../composer/draft-content/draft-content-store';
import { CodeBody } from '../CodeBody';
import { DiffBody } from '../DiffBody';
import { TerminalBody } from '../TerminalBody';

vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAuiState: (read: (state: object) => unknown) => read({ threadListItem: { id: 'draft' } }),
}));
vi.mock('../../chat-tool-context', () => ({ useOpenFile: () => files }));
const files = vi.hoisted(() => ({ openFile: vi.fn(), revealFile: vi.fn(), openDiff: vi.fn() }));
const writeText = vi.fn().mockResolvedValue(undefined);
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(navigator, { clipboard: { writeText } });
});

const copy = () => act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Copy' })));
const rows = (testId: string) => [
  ...screen.getByTestId(testId).querySelectorAll<HTMLElement>('[data-slot=code-block-line]'),
];
/** The style of the token that holds `text` in a row. */
const token = (row: HTMLElement, text: string) =>
  [...row.querySelectorAll<HTMLElement>('span[style*="color"]')].find((span) => span.textContent?.includes(text))
    ?.style;

it('heads a read with its file, language, wrap, Open in editor and Copy', async () => {
  const lines = ['const count = 2;', 'return count;'].map((text, index) => ({ number: 41 + index, text }));
  render(<CodeBody id="r" path="src/total.ts" lines={lines} testId="read" />);
  expect(screen.getByTestId('read').querySelector('[data-slot=code-block-title]')).toHaveTextContent('src/total.ts');
  expect(screen.getByTestId('read-language')).toHaveTextContent('ts');

  const open = screen.getByTestId('read-open');
  expect(open).toHaveAttribute('data-transcript-desktop-action');
  expect(screen.getByRole('button', { name: 'Copy' })).not.toHaveAttribute('data-transcript-desktop-action');
  fireEvent.click(open);
  expect(files.openFile).toHaveBeenCalledWith('src/total.ts', { source: true, line: 40, character: 0 });
  expect(files.revealFile).toHaveBeenCalledWith('src/total.ts');
  await copy();
  expect(writeText).toHaveBeenCalledWith('const count = 2;\nreturn count;');

  const wrap = screen.getByRole('button', { name: 'Wrap lines' });
  expect(wrap).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(wrap);
  expect(wrap).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByTestId('read').querySelector('pre')).toHaveAttribute('data-wrap', 'true');
});

it('copies a patch, marks changed words and counts omitted lines without repeating the file header', async () => {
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
  const openDiff = vi.fn();
  render(<DiffBody id="d" hunks={hunks} path="a.ts" onOpenDiff={openDiff} testId="diff" />);
  expect(rows('diff').map((row) => row.dataset.unnumbered ?? row.style.counterSet)).toEqual([
    'line 41',
    'line 41',
    'line 42',
    'true',
    'line 90',
  ]);
  expect(screen.queryByTestId('diff-open-diff')).toBeNull();
  expect(screen.getByText('47 lines not changed')).toBeVisible();
  expect(
    rows('diff')
      .slice(0, 2)
      .map((row) => row.querySelector('mark')?.textContent),
  ).toEqual(['1', '2']);
  await copy();
  expect(writeText).toHaveBeenCalledWith(
    '-const count = 1;\n+const count = 2;\n const total = count * 3;\n return total;',
  );
});

it('highlights every token kind, with each side and hunk of an edit on its own', async () => {
  const code = ['const total = 2;', '// done'].map((text, index) => ({ number: index + 1, text }));
  // A `/*` the edit removed, or one an earlier hunk left open, comments out nothing that follows.
  const hunks = [
    { oldStart: 1, oldLines: 2, newStart: 1, newLines: 2, lines: ['-/* old', '+const a = 1;', ' const b = 2;'] },
    { oldStart: 50, oldLines: 1, newStart: 50, newLines: 1, lines: [' /* the file goes on'] },
    { oldStart: 90, oldLines: 1, newStart: 90, newLines: 1, lines: [' const c = 3;'] },
  ];
  render(
    <>
      <CodeBody id="r" path="a.ts" lines={code} testId="read" />
      <DiffBody id="d" hunks={hunks} path="a.ts" testId="diff" />
    </>,
  );
  await waitFor(() => {
    const [first, second] = rows('read');
    expect(token(first!, 'const')?.color).toBe('var(--mf-code-kw)');
    expect(token(first!, '2')?.color).toBe('var(--mf-code-num)');
    expect(token(second!, 'done')?.fontStyle).toBe('italic');
    const [removed, added, context, , open, , last] = rows('diff');
    expect(token(removed!, 'old')?.color).toBe('var(--mf-code-cmt)');
    expect(token(added!, 'const')?.color).toBe('var(--mf-code-kw)');
    expect(token(context!, 'const')?.color).toBe('var(--mf-code-kw)');
    expect(token(open!, 'goes on')?.color).toBe('var(--mf-code-cmt)');
    expect(token(last!, 'const')?.color).toBe('var(--mf-code-kw)');
  });
});

it('wraps a terminal by default and keeps a trailing blank row, once, in the rows and in Copy', async () => {
  render(<TerminalBody id="t" command="ls" output={'first\n\n'} />);
  expect(screen.getByTestId('chat-bash-output')).toHaveAttribute('data-wrap', 'true');
  expect(rows('chat-bash-output').map((row) => row.textContent)).toEqual(['$ ls', 'first', '\n']);
  await copy();
  expect(writeText).toHaveBeenCalledWith('first\n');
});

it('previews distant changes and adds a keyboard-selected line to the draft', () => {
  const lines = ['-first', '+start', ...Array.from({ length: 22 }, (_, i) => ' middle ' + i), '-last', '+finish'];
  const hunks = [{ oldStart: 1, newStart: 1, oldLines: 24, newLines: 24, lines }];
  render(<DiffBody id="long" hunks={hunks} path="guide.txt" testId="long" />);
  expect(screen.getByText('finish')).toBeVisible();
  expect(screen.queryByText('middle 9')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show 20 more lines' }));
  expect(screen.getByText('middle 9')).toBeVisible();
  const old = screen.getByRole('button', { name: 'Comment on removed line 24' });
  fireEvent.keyDown(old, { key: 'ArrowDown' });
  const added = screen.getByRole('button', { name: 'Comment on added line 24' });
  expect(added).toHaveFocus();
  fireEvent.click(added);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Keep the original ending' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add to message' }));
  expect(useDraftContent.getState().byThread.draft).toEqual([
    expect.objectContaining({
      filePath: 'guide.txt',
      startLine: 24,
      endLine: 24,
      lineContent: 'finish',
      note: 'Keep the original ending',
    }),
  ]);
});
