import type { ReactNode } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ToolPart, ToolStatus } from '../../../view-model/turn/types';
import { ToolBody, hasToolBody } from '../ToolBody';

vi.mock('../../chat-tool-context', () => ({
  useChatId: () => 'chat',
  useOpenFile: () => ({ openFile: files.openFile, revealFile: files.revealFile, openDiff: files.openDiff }),
}));
vi.mock('../../../links/use-open-link', () => ({ useOpenLink: () => ({ open: opened, openIn: opened }) }));
vi.mock('../../../messages/turn/use-background-start', () => ({ useBackgroundStart: () => background.startedAt }));
vi.mock('../BackgroundOutput', () => ({
  BackgroundOutput: ({ launch }: { launch: string }) => <div data-testid="background">{launch}</div>,
}));
vi.mock('../../ToolResultExpand', () => ({
  ToolResultExpand: ({
    toolUseId,
    fullBytes,
    truncatedContent,
    renderPreview,
  }: {
    toolUseId: string;
    fullBytes: number;
    truncatedContent: string;
    renderPreview?: (content: string) => ReactNode;
  }) => (
    <>
      <div data-testid="expand">{`${toolUseId}:${fullBytes}`}</div>
      {renderPreview?.(truncatedContent)}
    </>
  ),
}));
const opened = vi.fn();
const { background, files } = vi.hoisted(() => ({
  background: { startedAt: undefined as number | undefined },
  files: { openFile: vi.fn(), revealFile: vi.fn(), openDiff: vi.fn() },
}));
beforeEach(() => {
  background.startedAt = undefined;
  vi.clearAllMocks();
});
const lineTexts = (frame: HTMLElement) =>
  [...frame.querySelectorAll('[data-slot=code-block-line-content]')].map((line) => line.textContent);

const part = (toolName: string, args: object, result?: unknown) =>
  ({
    type: 'tool-call',
    toolCallId: 'call',
    toolName,
    args,
    argsText: '',
    result,
    status: { type: 'complete' },
  }) as unknown as ToolPart;
const show = (value: ToolPart, status: ToolStatus = 'success') =>
  render(
    <TooltipProvider>
      <ToolBody part={value} status={status} />
    </TooltipProvider>,
  );

describe('ToolBody', () => {
  it('offers a disclosure for an edit with no diff or output', () => {
    const edit = part('Edit', { file_path: 'a.ts' });
    expect(hasToolBody(edit, 'success')).toBe(true);
    show(edit);
    expect(screen.getByText('Diff unavailable')).toBeVisible();
  });

  it('renders tool code through focusable Code Block lines', () => {
    show(part('Read', { file_path: 'a.ts' }, '     8→const a = 1;\n     9→'));
    const frame = screen.getByTestId('read-card-code-preview');
    expect(frame).toHaveAttribute('data-slot', 'code-block');
    expect(frame.querySelector('pre')).toHaveAttribute('tabindex', '0');
    expect(frame.querySelectorAll('[data-slot=code-block-line]')).toHaveLength(2);
  });

  it('numbers a read file as the CLI numbered it, its reminders apart', () => {
    const reminder = '<system-reminder>\nMind the license.\n</system-reminder>';
    show(part('Read', { file_path: 'a.ts' }, `     8→const a = 1;\n     9→\n\n${reminder}`));
    const frame = screen.getByTestId('read-card-code-preview');
    // Code Block's own gutter, started at the file's line: `startLine` resets the counter one below it.
    expect(frame.querySelector('pre')).toHaveAttribute('data-numbered', 'true');
    expect(frame.querySelector('pre')!.style.counterReset).toBe('line 7');
    expect(lineTexts(frame)).toEqual(['const a = 1;', '\n']);
    expect(screen.getByTestId('chat-read-reminder')).toHaveTextContent('Mind the license.');
    expect(screen.queryByText(/system-reminder/)).toBeNull();
  });

  it('says nothing of reminders where there are none', () => {
    show(part('Read', { file_path: 'a.ts' }, '     1→a\n     2→b'));
    expect(screen.queryByTestId('chat-read-reminder')).toBeNull();
  });

  it('shows an image-only read without a generic arguments body', () => {
    show(part('Read', { file_path: 'a.png' }, { images: [{ mimeType: 'image/png', base64: 'AA==' }] }));
    expect(screen.getByTestId('chat-tool-images')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-call-args')).toBeNull();
  });

  it('names an MCP call by its raw tool name', () => {
    show(part('mcp__claude_ai_github__get_issue', { id: 1 }, 'ok'));
    expect(screen.queryByTestId('chat-call-tool')).not.toBeInTheDocument();
  });

  it('offers the whole of a structured result the daemon cut short', () => {
    const result = { content: 'Error: …', structuredPatch: [], truncated: true, fullBytes: 51_191 };
    show(part('Edit', { file_path: 'a', old_string: 'a', new_string: 'b' }, result), 'failed');
    expect(screen.getByTestId('expand')).toHaveTextContent('call:51191');
  });

  it('leaves no escape sequence in a command’s output', () => {
    const esc = '\u001b';
    const output = [
      `${esc}]0;building${esc}\\${esc}[32mok${esc}[0m`,
      `${esc}]8;;https://example.com\u0007docs${esc}]8;;\u0007`,
      `${esc}(B${esc}7plain${esc}8`,
      `${esc}]0;cut`,
      'last',
    ].join('\n');
    show(part('Bash', { command: 'x' }, output));
    expect(screen.getByTestId('chat-bash-output').textContent).toBe('$ xokdocsplain\nlast');
  });

  it('clamps a long file and shows the rest on request', () => {
    const text = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\n');
    show(part('Read', { file_path: 'a.ts' }, text));
    expect(screen.queryByText('line 30')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all 30 lines' }));
    expect(screen.getByText('line 30')).toBeVisible();
  });

  it('draws an edit with one line number per row and its sign', () => {
    show(part('Edit', { file_path: 'a.ts', old_string: 'one\ntwo', new_string: 'one\nthree' }, 'ok'));
    const lines = [...screen.getByTestId('chat-edit-diff').querySelectorAll<HTMLElement>('[data-diff]')];
    // The number is the gutter's counter, set per line; the sign is the variant's marker.
    expect(
      lines.map((line) => [line.dataset.diff, line.dataset.variant, line.style.counterSet, line.textContent]),
    ).toEqual([
      ['ctx', 'default', 'line 1', 'one'],
      ['del', 'removed', 'line 2', 'Removed: two'],
      ['add', 'added', 'line 2', 'Added: three'],
    ]);
  });

  it('pads every body with Code Block’s own spacing, the diff included', () => {
    const { unmount } = show(part('Edit', { file_path: 'a.ts', old_string: 'one', new_string: 'two' }, 'ok'));
    const diff = screen.getByTestId('chat-edit-diff').querySelector('pre')!.className;
    unmount();
    show(part('Read', { file_path: 'a.ts' }, 'one'));
    const read = document.querySelector('[data-slot=code-block-content]')!.className;
    expect(diff).toBe(read);
    expect(diff).not.toMatch(/(^|\s)\S*py-1(\s|$)/);
  });

  it('shows why an edit failed, and what it tried to change', () => {
    show(part('Edit', { file_path: 'a', old_string: 'a', new_string: 'b' }, 'String not found'), 'failed');
    expect(screen.getByTestId('chat-tool-error')).toHaveTextContent('String not found');
    expect(screen.getByTestId('chat-edit-diff')).toHaveTextContent('Removed: a');
  });

  it.each([
    ['Read', { file_path: 'a' }],
    ['Grep', { pattern: 'x' }],
    ['Edit', { file_path: 'a', old_string: 'a', new_string: 'b' }],
    ['Write', { file_path: 'a', content: 'x' }],
    ['Bash', { command: 'x' }],
    ['WebFetch', { url: 'https://example.com' }],
    ['mcp__a__b', { q: 1 }],
  ])('offers the whole of a failed %s the daemon cut short', (name, args) => {
    show(part(name, args, { content: 'boom', truncated: true, fullBytes: 9000 }), 'failed');
    expect(screen.getByTestId('expand')).toHaveTextContent('call:9000');
  });

  it.each([['1\tone\n2\ttwo\nplain'], ['1→a\n\n<system-reminder>kept</system-reminder>\nend'], ['first\n2\tsecond']])(
    'shows a written file whole, however its lines look (%j)',
    (content) => {
      show(part('Write', { file_path: 'a.tsv', content }, 'File created successfully at: a.tsv'));
      const shown = [
        ...screen.getByTestId('chat-write-code').querySelectorAll('[data-slot=code-block-line-content]'),
      ].map((line) => (line.textContent === '\n' ? '' : line.textContent));
      expect(shown.join('\n')).toBe(content);
    },
  );

  it('keeps every line of a read whose file starts with a number of its own', () => {
    show(part('Read', { file_path: 'a.tsv' }, '7\tone\n12\ttwo\nplain'));
    const shown = [
      ...screen.getByTestId('read-card-code-preview').querySelectorAll('[data-slot=code-block-line-content]'),
    ].map((l) => l.textContent);
    expect(shown.join('\n')).toBe('7\tone\n12\ttwo\nplain');
  });

  it.each([
    'Command running in background with ID: b1. Output is being written to: /tmp/b1.output',
    'Command did not complete within its 120s timeout and was moved to the background (ID: b1). Output is being written to: /tmp/b1.output',
  ])('reads the output of a command the CLI moved to the background itself (%s)', (launch) => {
    show(part('Bash', { command: 'pnpm dev' }, launch));
    expect(screen.getByTestId('background')).toHaveTextContent('b1');
  });

  it('reads the output of a command the daemon lists as a running task, whatever the call said', () => {
    background.startedAt = 1000;
    show(part('Bash', { command: 'pnpm dev' }, 'ok'), 'running');
    expect(screen.getByTestId('background')).toBeVisible();
  });

  it('shows a written file’s content', () => {
    show(part('Write', { file_path: 'a.ts', content: 'x' }, 'File created successfully at: a.ts'));
    const frame = screen.getByTestId('chat-write-code');
    expect(frame.querySelector('[data-slot=code-block-title]')).toHaveTextContent('a.ts');
    expect(lineTexts(frame)).toEqual(['x']);
  });

  it('prints a command and its output, without escape codes', () => {
    show(part('Bash', { command: 'ls', description: 'List files' }, '\u001b[32ma.ts\u001b[0m'));
    expect(screen.getByTestId('chat-bash-output')).toHaveTextContent('$ lsa.ts');
    expect(screen.getByTestId('chat-bash-description')).toHaveTextContent('List files');
    expect(screen.getByRole('region', { name: 'Command output' })).toHaveAttribute('tabindex', '0');
  });

  it('preserves preview text with the same terminal cleanup as ordinary Bash output', () => {
    const content = '\u001b[32mfirst\u001b[0m second';
    show(part('Bash', { command: 'ls' }, { content, truncated: true, fullBytes: 9000 }));
    expect(screen.getByTestId('expand')).toHaveTextContent('call:9000');
    expect(screen.getByTestId('chat-bash-output').textContent).toBe('first second');
  });

  it('colors Grep locations without changing whitespace, punctuation, or line endings', () => {
    const result = 'src/a.ts:12:  const foo = 1;\r\nplain:metadata\n./b.ts:9:  x:y';
    show(part('Grep', { pattern: 'x' }, result));
    const preview = screen.getByTestId('search-card-plain-body').querySelector('pre');
    expect(preview?.textContent).toBe(result);
    expect(screen.getByText('src/a.ts:12:')).toHaveClass('text-muted-foreground');
    expect(screen.getByText('./b.ts:9:')).toHaveClass('text-muted-foreground');
    expect(preview?.querySelector('mark')).toHaveTextContent('x');
  });

  it('removes Grep error wrappers while preserving the result whitespace', () => {
    const text = '  src/a.ts:12: x\r\n  ';
    show(part('Grep', { pattern: 'x' }, `<tool_use_error><error>${text}</error></tool_use_error>`));
    expect(screen.getByTestId('search-card-plain-body').querySelector('pre')?.textContent).toBe(text);
  });

  it.each([
    ['over 200 lines', 'a.ts:1: x\r\n'.repeat(201)],
    ['a line over 2,000 characters', 'a.ts:1: x' + 'a'.repeat(2_000) + '\n'],
    ['over 500 matches', 'a.ts:1: ' + 'x'.repeat(501) + '\n  '],
    ['an overwide location', 'a.ts:1: x\n' + 'a'.repeat(80) + '.ts:2: x\n'],
  ])('preserves the raw text without decorating %s', (_case, result) => {
    show(part('Grep', { pattern: 'x' }, result));
    const preview = screen.getByTestId('search-card-plain-body').querySelector('pre');
    expect(preview?.textContent).toBe(result);
    expect(preview?.children).toHaveLength(0);
  });

  it('opens a fetched page where links open', () => {
    show(part('WebFetch', { url: 'https://example.com' }, 'A page'));
    fireEvent.click(within(screen.getByTestId('web-fetch-card-url')).getByRole('link'));
    expect(opened).toHaveBeenCalledWith('https://example.com');
  });

  it('lists a web search’s pages as Trace’s Sources, each opening where links open', () => {
    const result = 'Links: [{"title":"Install Astro","url":"https://docs.astro.build/"}]\n\nUse create-astro.';
    show(part('WebSearch', { query: 'astro' }, result));
    const sources = screen.getByTestId('web-search-sources');
    expect(sources).toHaveAttribute('data-slot', 'trace');
    const link = within(sources).getByRole('link', { name: 'Install Astro' });
    fireEvent.click(link);
    expect(opened).toHaveBeenCalledWith('https://docs.astro.build/');
    expect(screen.getByTestId('web-fetch-card-summary')).toHaveTextContent('Use create-astro.');
    expect(screen.queryByText(/^Links:/)).toBeNull();
  });

  it('preserves the original fetched summary text', () => {
    show(part('WebFetch', { url: 'https://example.com' }, 'Read `rate_limits` first.'));
    const summary = screen.getByTestId('web-fetch-card-summary');
    expect(summary).toHaveTextContent('Read `rate_limits` first.');
  });

  it('renders a call body when arguments and output are empty', () => {
    show(part('mcp__a__b', {}, ''));
    expect(screen.getByTestId('chat-call-args')).toHaveTextContent('{}');
  });

  it('shows a call’s arguments and its result, or its error', () => {
    const { rerender } = show(part('mcp__a__b', { q: 1 }, 'fine'));
    expect(screen.getByTestId('chat-call-args')).toHaveTextContent('{ "q": 1 }');
    expect(within(screen.getByTestId('chat-call-body')).getByText('Result')).toBeVisible();
    rerender(
      <TooltipProvider>
        <ToolBody part={part('mcp__a__b', { q: 1 }, '404')} status="failed" />
      </TooltipProvider>,
    );
    expect(within(screen.getByTestId('chat-call-body')).getByText('Error')).toHaveClass('text-fail');
  });
});

it.each<[string, ToolPart, ToolStatus, boolean]>([
  ['a read still running', part('Read', { file_path: 'a' }), 'running', false],
  ['a command that printed nothing', part('Bash', { command: 'true' }, ''), 'success', true],
  ['a running command', part('Bash', { command: 'ls' }), 'running', false],
  ['a background command', part('Bash', { command: 'ls', run_in_background: true }), 'running', true],
  ['a call with arguments', part('docs__search', { q: 1 }), 'running', true],
  ['a call without any', part('docs__search', {}), 'running', false],
])('%s', (_name, value, status, expected) => expect(hasToolBody(value, status)).toBe(expected));
