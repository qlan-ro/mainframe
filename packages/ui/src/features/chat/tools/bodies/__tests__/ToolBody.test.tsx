import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { HostProvider } from '@/lib/host';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import type { ToolPart, ToolStatus } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { ToolBody, hasToolBody } from '../ToolBody';

vi.mock('../../chat-tool-context', () => ({ useChatId: () => 'chat', useOpenFile: () => ({ openFile }) }));
vi.mock('../../../messages/turn/use-background-start', () => ({ useBackgroundStart: () => background.startedAt }));
vi.mock('../BackgroundOutput', () => ({
  BackgroundOutput: ({ launch }: { launch: string }) => <div data-testid="background">{launch}</div>,
}));
vi.mock('@/lib/api/chats', () => ({ getToolResultContent: full }));
const background = vi.hoisted(() => ({ startedAt: undefined as number | undefined }));
const openFile = vi.hoisted(() => vi.fn());
const full = vi.hoisted(() => vi.fn());
beforeEach(() => {
  background.startedAt = undefined;
  full.mockReset();
});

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
const host = new FakeHostBridge({ daemon: { port: 1 } });
const body = (value: ToolPart, status: ToolStatus = 'success') => (
  <HostProvider host={host}>
    <TooltipProvider>
      <ToolBody part={value} status={status} />
    </TooltipProvider>
  </HostProvider>
);
const CHANGE = { file_path: 'a.ts', old_string: 'one\ntwo', new_string: 'one\nthree' };

it.each<[string, ToolPart, ToolStatus, boolean]>([
  ['a read still running', part('Read', { file_path: 'a' }), 'running', false],
  ['an edit with no diff or output', part('Edit', { file_path: 'a' }), 'success', true],
  ['a command that printed nothing', part('Bash', { command: 'true' }, ''), 'success', true],
  ['a running command', part('Bash', { command: 'ls' }), 'running', false],
  ['a background command', part('Bash', { command: 'ls', run_in_background: true }), 'running', true],
  ['a call with arguments', part('docs__search', { q: 1 }), 'running', true],
  ['a call without any', part('docs__search', {}), 'running', false],
])('says whether %s has a body', (_name, value, status, expected) => expect(hasToolBody(value, status)).toBe(expected));

const read = (result: string) => part('Read', { file_path: 'a.ts' }, result);
const write = (content: string) => part('Write', { file_path: 'a.ts', content }, 'File created successfully at: a.ts');
const REMINDER = '<system-reminder>\nMind the license.\n</system-reminder>';

it.each<[string, ToolPart, number, string[], string | undefined]>([
  [
    'a read the CLI numbered, its reminder apart',
    read(`     8→const a = 1;\n     9→\n\n${REMINDER}`),
    8,
    ['const a = 1;', ''],
    'Mind the license.',
  ],
  ['a numbered read', read('     1→a\n     2→b'), 1, ['a', 'b'], undefined],
  ['a read with a note after the file', read('     1→a\n     2→b\nnote'), 1, ['a', 'b', 'unnumbered: note'], undefined],
  ['a read file with its own numbers', read('7\tone\n12\ttwo\nplain'), 1, ['7\tone', '12\ttwo', 'plain'], undefined],
  ['a written file of numbered lines', write('1\tone\n2\ttwo\nplain'), 1, ['1\tone', '2\ttwo', 'plain'], undefined],
  [
    'a written file holding a reminder',
    write('1→a\n\n<system-reminder>kept</system-reminder>\nend'),
    1,
    ['1→a', '', '<system-reminder>kept</system-reminder>', 'end'],
    undefined,
  ],
  ['a written file numbered late', write('first\n2\tsecond'), 1, ['first', '2\tsecond'], undefined],
])('shows %s line by line', (_case, value, first, lines, reminder) => {
  const { container } = render(body(value));
  expect(container.querySelector('[data-slot=code-block-title]')).toHaveTextContent('a.ts');
  // Code Block's own gutter counts on from one below the first line.
  const pre = container.querySelector('pre')!;
  expect(pre).toHaveAttribute('data-numbered', 'true');
  expect(pre.style.counterReset).toBe(`line ${first - 1}`);
  const rows = [...pre.querySelectorAll<HTMLElement>('[data-slot=code-block-line]')];
  const shown = rows.map((row) => (row.dataset.unnumbered ? 'unnumbered: ' : '') + row.textContent);
  expect(shown.map((text) => (text === '\n' ? '' : text))).toEqual(lines);
  expect(screen.queryByTestId('chat-read-reminder')?.textContent).toBe(reminder);
});

it('clamps a long file and shows the rest on request', () => {
  render(body(read(Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join('\n'))));
  expect(screen.queryByText('line 30')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show all 30 lines' }));
  expect(screen.getByText('line 30')).toBeVisible();
});

it('shows an image-only read without a generic arguments body', () => {
  render(body(part('Read', { file_path: 'a.png' }, { images: [{ mimeType: 'image/png', base64: 'AA==' }] })));
  expect(screen.getByTestId('chat-tool-images')).toBeInTheDocument();
  expect(screen.queryByTestId('chat-call-args')).toBeNull();
});

const CHANGED = [
  ['ctx', 'default', 'line 1', 'one'],
  ['del', 'removed', 'line 2', 'Removed: two'],
  ['add', 'added', 'line 2', 'Added: three'],
];
// Codex's parser can end the last hunk with an empty line.
const CODEX_PATCH = {
  content: 'OK',
  structuredPatch: [
    { oldStart: 4, oldLines: 1, newStart: 4, newLines: 1, lines: ['-timeout = 5', '+timeout = 10', ''] },
  ],
};
const CODEX_CHANGED = [
  ['del', 'removed', 'line 4', 'Removed: timeout = 5'],
  ['add', 'added', 'line 4', 'Added: timeout = 10'],
];

it.each<[string, object, unknown, ToolStatus, string[][], string | undefined]>([
  ['the change its arguments name', CHANGE, 'ok', 'success', CHANGED, undefined],
  ['what it tried to change, and why it failed', CHANGE, 'Not found', 'failed', CHANGED, 'Not found'],
  [
    'a Codex patch',
    { file_path: 'a.ts', old_string: '', new_string: '' },
    CODEX_PATCH,
    'success',
    CODEX_CHANGED,
    undefined,
  ],
  ['a note for a bare acknowledgement', { file_path: 'a.ts' }, 'OK', 'success', [], undefined],
  ['a note when nothing came back', { file_path: 'a.ts' }, undefined, 'success', [], undefined],
])('opens an edit on %s', (_case, args, result, status, rows, error) => {
  const { container } = render(body(part('Edit', args, result), status));
  const lines = [...container.querySelectorAll<HTMLElement>('[data-diff]')];
  // The number is the gutter's counter, set per line; the sign is the variant's marker.
  expect(
    lines.map((line) => [line.dataset.diff, line.dataset.variant, line.style.counterSet, line.textContent]),
  ).toEqual(rows);
  expect(screen.queryAllByText('Diff unavailable')).toHaveLength(rows.length ? 0 : 1);
  expect(screen.queryByTestId('chat-tool-error')?.textContent).toBe(error);
  expect(screen.queryByText('OK')).toBeNull();
});

const CUT = { content: 'boom', truncated: true, fullBytes: 9000 };
it.each([
  ['Read', { file_path: 'a' }, CUT],
  ['Grep', { pattern: 'x' }, CUT],
  ['Edit', CHANGE, CUT],
  ['Edit', CHANGE, { ...CUT, structuredPatch: [] }],
  ['Write', { file_path: 'a', content: 'x' }, CUT],
  ['Bash', { command: 'x' }, CUT],
  ['WebFetch', { url: 'https://example.com' }, CUT],
  ['mcp__a__b', { q: 1 }, CUT],
])('offers the whole of a failed %s the daemon cut short', (name, args, result) => {
  render(body(part(name, args, result), 'failed'));
  expect(screen.getByTestId('tool-result-expand-toggle')).toHaveTextContent('Show full output · 9 KB');
});

it('prints a command and what it wrote without escape sequences, whole or cut short', () => {
  const esc = '\u001b';
  const printed = [
    `${esc}]0;building${esc}\\${esc}[32mok${esc}[0m`,
    `${esc}]8;;https://example.com\u0007docs${esc}]8;;\u0007`,
    `${esc}(B${esc}7plain${esc}8`,
    `${esc}]0;cut`,
    'last',
  ].join('\n');
  const args = { command: 'ls', description: 'List files' };
  const { rerender } = render(body(part('Bash', args, printed)));
  // The row above is named by it already.
  expect(screen.queryByText('List files')).toBeNull();
  expect(screen.getByRole('region', { name: 'Command output' })).toHaveAttribute('tabindex', '0');
  expect(screen.getByTestId('chat-bash-output').textContent).toBe('$ lsokdocsplain\nlast');

  rerender(body(part('Bash', args, { content: printed, truncated: true, fullBytes: 9000 })));
  expect(screen.getByTestId('tool-result-expand-toggle')).toHaveTextContent('Show full output · 9 KB');
  expect(screen.getByTestId('chat-bash-output').textContent).toBe('okdocsplain\nlast');
});

const PRINTED = ' M a.ts\n<error>kept</error>';
const ABORTED = 'Command was aborted before completion';
it.each<[string, ToolPart, ToolStatus, string]>([
  ['a command’s output', part('Bash', { command: 'git status -s' }, `${PRINTED}\n`), 'success', PRINTED],
  ['a file without line numbers', read(`${PRINTED}\n`), 'success', PRINTED],
  ['a stopped command', part('Bash', {}, ` M a\n<error>${ABORTED}</error>`), 'stopped', ` M a\n${ABORTED}`],
])('shows and copies %s as it was printed', async (_case, value, status, text) => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.assign(navigator, { clipboard: { writeText } });
  const { container } = render(body(value, status));
  const rows = [...container.querySelectorAll('[data-slot=code-block-line]')].map((row) => row.textContent);
  expect(rows.slice(-2).join('\n')).toBe(text);
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Copy' })));
  expect(writeText).toHaveBeenCalledWith(text);
});

const COMMAND = 'cd "C:\\\\tmp" && printf "a\\\\nb \\"q\\"" |\n  tail -2';
const shell = (result?: unknown) => part('Bash', { command: COMMAND }, result);
const output = () => screen.getByTestId('chat-bash-output').textContent;

it.each<[string, ToolPart, ToolStatus, string]>([
  ['running in the foreground', shell(), 'running', `$ ${COMMAND}`],
  ['stopped before it printed', shell(), 'stopped', `$ ${COMMAND}`],
  ['settled without output', shell(''), 'success', `$ ${COMMAND}(no output)`],
  ['cut short', shell({ content: 'last', truncated: true, fullBytes: 9000 }), 'success', `$ ${COMMAND}last`],
])('keeps the exact command of a command %s on touch', (_case, value, status, shown) => {
  document.documentElement.dataset.transcriptDensity = 'touch';
  onTestFinished(() => void delete document.documentElement.dataset.transcriptDensity);
  render(body(value, status));
  expect(output()).toBe(shown);
  expect(screen.queryByTestId('chat-call-args')).toBeNull();
});

it('keeps the exact command of a cut-short command once its whole output loads on touch', async () => {
  document.documentElement.dataset.transcriptDensity = 'touch';
  onTestFinished(() => void delete document.documentElement.dataset.transcriptDensity);
  full.mockResolvedValue('first\nlast');
  render(
    <DaemonPortProvider port={0}>
      <TooltipProvider>
        <ToolBody part={shell({ content: 'last', truncated: true, fullBytes: 9000 })} status="success" />
      </TooltipProvider>
    </DaemonPortProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('tool-result-expand-toggle')).toBeEnabled());
  fireEvent.click(screen.getByTestId('tool-result-expand-toggle'));
  const whole = await screen.findByTestId('tool-result-expand-full');
  expect(full).toHaveBeenCalledWith(0, 'chat', 'call', undefined);
  expect(whole.textContent).toBe(`$ ${COMMAND}\nfirst\nlast`);
});

it.each<[string, string | undefined, ToolStatus]>([
  ['while it runs on desktop', undefined, 'running'],
  ['awaiting approval on touch', 'touch', 'awaiting-approval'],
])('shows a command’s arguments %s', (_case, density, status) => {
  if (density) document.documentElement.dataset.transcriptDensity = density;
  onTestFinished(() => void delete document.documentElement.dataset.transcriptDensity);
  render(body(shell(), status));
  expect(screen.getByTestId('chat-call-args').textContent).toBe(`{ "command": ${JSON.stringify(COMMAND)} }`);
  expect(screen.queryByTestId('chat-bash-output')).toBeNull();
});

it.each<[string, string, number | undefined, ToolStatus]>([
  [
    'the agent started there',
    'Command running in background with ID: b1. Output is being written to: /tmp/b1.output',
    undefined,
    'success',
  ],
  [
    'the CLI moved there',
    'Command did not complete within its 120s timeout and was moved to the background (ID: b1). Output is being written to: /tmp/b1.output',
    undefined,
    'success',
  ],
  ['the daemon lists as running, whatever the call said', 'ok', 1000, 'running'],
])('reads the background output of a command %s', (_case, launch, startedAt, status) => {
  background.startedAt = startedAt;
  render(body(part('Bash', { command: 'pnpm dev' }, launch), status));
  expect(screen.getByTestId('background')).toHaveTextContent(launch);
});

const LOCATED = 'src/a.ts:12:  const foo = 1;\r\nplain:<error>metadata</error>\n./b.ts:9:  x:y';
const PADDED = '  src/a.ts:12: x\r\n  ';
it.each([
  ['marks locations and matches', LOCATED, LOCATED, ['src/a.ts:12:', './b.ts:9:', 'x']],
  ['drops the error wrapper', `<tool_use_error>${PADDED}</tool_use_error>`, PADDED, ['  src/a.ts:12:', 'x']],
  ['leaves over 200 lines plain', 'a.ts:1: x\r\n'.repeat(201), undefined, []],
  ['leaves a line over 2,000 characters plain', 'a.ts:1: x' + 'a'.repeat(2_000) + '\n', undefined, []],
  ['leaves over 500 matches plain', 'a.ts:1: ' + 'x'.repeat(501) + '\n  ', undefined, []],
  ['leaves an overwide location plain', 'a.ts:1: x\n' + 'a'.repeat(80) + '.ts:2: x\n', undefined, []],
])('keeps every character of a search and %s', (_case, result, text, marked) => {
  render(body(part('Grep', { pattern: 'x' }, result)));
  const preview = screen.getByTestId('search-card-plain-body').querySelector('pre')!;
  expect(preview.textContent).toBe(text ?? result);
  expect([...preview.querySelectorAll('.text-muted-foreground, mark')].map((node) => node.textContent)).toEqual(marked);
  expect(preview.childElementCount > 0).toBe(marked.length > 0);
});

it('shows a call’s arguments and its result, or its error', () => {
  const { rerender } = render(body(part('mcp__a__b', {}, '')));
  expect(screen.getByTestId('chat-call-args')).toHaveTextContent('{}');
  expect(screen.queryByTestId('chat-call-result')).toBeNull();
  rerender(body(part('mcp__a__b', { q: 1 }, 'fine')));
  expect(screen.getByTestId('chat-call-args')).toHaveTextContent('{ "q": 1 }');
  expect(screen.getByTestId('chat-call-result')).toHaveTextContent('fine');
  expect(within(screen.getByTestId('chat-call-body')).getByText('Result')).toBeVisible();
  rerender(body(part('mcp__a__b', { q: 1 }, '404'), 'failed'));
  expect(within(screen.getByTestId('chat-call-body')).getByText('Error')).toHaveClass('text-fail');
});

it('opens a terminal location at its line and column and leaves bare paths alone', () => {
  render(body(part('Bash', { command: 'test' }, 'FAIL src/a.ts\n at (src/a.ts:31:25)'), 'failed'));
  const output = within(screen.getByTestId('chat-bash-output'));
  expect(output.getAllByRole('link')).toHaveLength(1);
  fireEvent.click(output.getByRole('link', { name: 'src/a.ts:31:25' }));
  expect(openFile).toHaveBeenCalledWith('src/a.ts', { line: 30, character: 24 });
});
