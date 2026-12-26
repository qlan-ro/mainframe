/**
 * A folded run of calls (`GroupRow`), as the Codex desktop app draws an activity group: one muted line, past-tense
 * phrases and counts; the whole row opens it, and its chevron follows the label.
 */
import { fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import type { ToolCallMessagePart } from '@assistant-ui/react';
import { useUiPrefs } from '@/store/ui-prefs';
import { onSurfaceIntent } from '@/store/surface-intents';
import { assistant, bash, denied, failed, running, text, tool, user } from './fixtures';
import { show } from './transcript-harness';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));

beforeEach(() => useUiPrefs.setState({ finishedWork: 'open' }));

const read = (id: string, overrides = {}) =>
  tool({ toolCallId: id, args: { file_path: `/src/${id}.ts` }, ...overrides });
const live = (...calls: ToolCallMessagePart[]) => [user('Hi'), assistant(calls, 'a', { running: true })];
const done = (...calls: ToolCallMessagePart[]) => [user('Hi'), assistant([...calls, text('Done.')], 'a')];
const group = (id: string) => screen.getByTestId(`chat-step-group-${id}-toggle`);
const row = (id: string) => screen.getByTestId(`chat-row-${id}-toggle`);
const line = (toggle: HTMLElement) => toggle.querySelector('[data-slot="trace-line"]')!;
const title = (toggle: HTMLElement) => toggle.querySelector('[data-slot="trace-title"]')!.textContent;

it('counts what the run did by kind on one line, and lists its steps once opened', () => {
  show(done(bash('b', 'pnpm test'), read('r1')));
  expect(group('b')).toHaveAccessibleName('Done: Read 1 file, ran 1 command');
  expect(screen.queryByTestId('chat-step-group-b-receipt')).toBeNull();
  // The chevron follows the words, inside the trigger.
  expect(line(group('b')).nextElementSibling!.querySelector('.lucide-chevron-right')).not.toBeNull();
  expect(screen.queryByTestId('chat-row-r1')).toBeNull();
  fireEvent.click(group('b'));
  expect(group('b')).toHaveAttribute('aria-expanded', 'true');
  expect(row('b')).toBeVisible();
  expect(row('r1')).toBeVisible();
});

it('counts denied calls beside the failures, never as one, and shows why instead of what they proposed', () => {
  const edit = (id: string, more: Partial<ToolCallMessagePart> = {}) =>
    tool({
      toolCallId: id,
      toolName: 'Edit',
      args: { file_path: `/src/${id}.ts`, old_string: 'a', new_string: 'b' },
      ...more,
    });
  // A declined Codex patch still carries the proposed hunk, and its result once said "OK".
  const content = 'The user declined this, so it never ran.';
  const structuredPatch = [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ['-a', '+b'] }];
  const declined = edit('e2', { ...denied, result: { content, structuredPatch } });
  show(done(bash('b', 'node --version'), bash('c', 'rm -rf build', denied), edit('e1'), declined));
  expect(group('b')).toHaveAccessibleName('Done: Edited 2 files, ran 2 commands, 2 denied');
  expect(line(group('b'))).not.toHaveAttribute('data-status');
  fireEvent.click(group('b'));
  expect(row('c')).toHaveAccessibleName('Denied running rm -rf build');
  expect(line(row('c'))).not.toHaveAttribute('data-status');
  expect(within(row('c')).queryByText('Failed')).toBeNull();

  expect(row('e2')).toHaveAccessibleName(/^Denied editing .*e2\.ts$/);
  expect(screen.getByTestId('chat-row-open-diff-e1')).toHaveAttribute('data-transcript-desktop-action');
  expect(screen.queryByTestId('chat-row-open-diff-e2')).toBeNull();
  fireEvent.click(row('e2'));
  const body = within(screen.getByTestId('chat-row-e2-body'));
  expect(body.getByTestId('chat-tool-denied')).toHaveTextContent(content);
  for (const other of ['chat-edit-diff', 'chat-write-code', 'chat-tool-error'])
    expect(body.queryByTestId(other)).toBeNull();
});

it('keeps the failure count while another call runs and settles with a neutral summary', () => {
  const lint = bash('b', 'pnpm lint', failed);
  const { update } = show(live(lint, read('r1', running)));
  const toggle = group('b');
  expect(toggle).toHaveAccessibleName(/^Running: Reading .*r1\.ts\s*1 failed$/);
  expect(line(toggle)).toHaveAttribute('data-status', 'running');
  update(done(lint, read('r1')));
  expect(group('b')).toBe(toggle);
  expect(toggle).toHaveAccessibleName('Done: Read 1 file, ran 1 command, 1 failed');
  expect(line(toggle)).not.toHaveAttribute('data-status');
});

it('counts the failures at the end of the line on the phone, which cuts a long label', () => {
  document.documentElement.dataset.transcriptDensity = 'touch';
  onTestFinished(() => void delete document.documentElement.dataset.transcriptDensity);
  show(done(bash('b', 'pnpm lint', failed), read('r1'), bash('c', 'ls')));
  expect(title(group('b'))).toBe('Read 1 file, ran 2 commands');
  expect(screen.getByTestId('chat-step-group-b-receipt')).toHaveTextContent(/^1 failed$/);
});

it('folds repeated calls of one integration tool inside the run, with their own count', () => {
  const mcp = (id: string) => tool({ toolCallId: id, toolName: 'mcp__linear__get_issue', args: { id } });
  show(done(mcp('m1'), mcp('m2'), mcp('m3'), bash('b', 'ls')));
  expect(group('m1')).toHaveAccessibleName('Done: Ran 1 command, called Linear 3 times');
  fireEvent.click(group('m1'));
  expect(screen.getByTestId('chat-step-repeat-m1-receipt')).toHaveTextContent('3 calls');
  expect(screen.queryByTestId('chat-row-m2')).toBeNull();
  fireEvent.click(screen.getByTestId('chat-step-repeat-m1-toggle'));
  expect(within(screen.getByTestId('chat-step-repeat-m1')).getByTestId('chat-row-m2')).toBeVisible();
  expect(row('b')).toBeVisible();
});

it('opens repeated calls on the failure the work ended on', () => {
  const mcp = (id: string, more = {}) =>
    tool({ toolCallId: id, toolName: 'mcp__linear__get_issue', args: { id }, ...more });
  show(done(mcp('m1'), mcp('m2', failed)));
  expect(group('m1')).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByTestId('chat-step-repeat-m1-receipt')).toHaveTextContent('2 calls, 1 failed');
  expect(screen.getByTestId('chat-step-repeat-m1-toggle')).toHaveAttribute('aria-expanded', 'true');
  expect(row('m2')).toHaveAttribute('aria-expanded', 'true');
  expect(row('m1')).toHaveAttribute('aria-expanded', 'false');
});

const readAction = [{ type: 'read', command: 'sed', name: 'a.rs', path: 'src/a.rs' }];
it.each([
  ['its description', 'pnpm test', 'Run the UI tests', undefined, 'Run the UI tests', 'Run the UI tests'],
  ['its command without one', 'pnpm test', undefined, undefined, 'Running pnpm test', 'Ran pnpm test'],
  ['its description over no Codex action', 'pnpm test', 'Run the UI tests', [], 'Run the UI tests', 'Run the UI tests'],
  ['its Codex read action', 'sed -n 1,9p a.rs', undefined, readAction, 'Reading src/a.rs', 'Read src/a.rs'],
])('names a shell call by %s, in its run and in its row', (_what, command, description, actions, going, settled) => {
  const call = (more: object = {}) =>
    bash('b', command, {
      args: { command, ...(description && { description }) },
      ...more,
      providerMetadata: actions && { codex: { commandActions: actions } },
    });
  const { update } = show(live(read('r1'), call({ result: undefined })));
  expect(title(group('r1'))).toBe(going);
  fireEvent.click(group('r1'));
  expect(title(row('b'))).toBe(going);
  fireEvent.click(row('b'));
  expect(screen.getByTestId('chat-row-b-body')).toHaveTextContent(command);
  update(done(read('r1'), call()));
  expect(group('r1')).toHaveTextContent(actions?.length ? 'Read 2 files' : 'Read 1 file, ran 1 command');
  expect(title(row('b'))).toBe(settled);
  expect(row('b')).toHaveAttribute('title', settled);
});

const compound = `/bin/zsh -lc 'cd examples && git status -sb | head -5; tail -4 build.log'`;
it.each([
  ['desktop', undefined, `Running ${compound}`, `Ran ${compound}`, `Failed to run ${compound}`],
  ['touch', 'touch', ...Array(3).fill('Check Git status and read build.log')],
])('names a bare command line on %s, live and settled, and keeps it in the body', (_on, density, ...titles) => {
  const [going, settled, failure] = titles as string[];
  if (density) document.documentElement.dataset.transcriptDensity = density;
  onTestFinished(() => void delete document.documentElement.dataset.transcriptDensity);
  const { update } = show(live(read('r1'), bash('b', compound, running)));
  expect(title(group('r1'))).toBe(going);
  fireEvent.click(group('r1'));
  expect(row('b')).toHaveAttribute('title', going);
  fireEvent.click(row('b'));
  expect(screen.getByTestId('chat-row-b-body')).toHaveTextContent(compound);
  update(done(read('r1'), bash('b', compound)));
  expect(group('r1')).toHaveAccessibleName('Done: Read 1 file, ran 1 command');
  expect(title(row('b'))).toBe(settled);
  expect(row('b')).toHaveAttribute('title', settled);
  expect(screen.queryByTestId('chat-row-b-receipt')).toBeNull();
  update(done(read('r1'), bash('b', compound, failed)));
  expect(row('b')).toHaveAttribute('title', failure);
  expect(line(row('b'))).toHaveAttribute('data-status', 'error');
  expect(screen.getByTestId('chat-row-b-receipt')).toHaveTextContent('exit 1');
  expect(screen.getByTestId('chat-row-b-body')).toHaveTextContent(compound);
});

it('opens an edit at the change after its leading context', () => {
  const events: unknown[] = [];
  onTestFinished(onSurfaceIntent((event) => events.push(event)));
  const structuredPatch = [
    { oldStart: 41, oldLines: 2, newStart: 41, newLines: 2, lines: [' context', '-before', '+after'] },
  ];
  show(
    done(
      tool({
        toolName: 'Edit',
        toolCallId: 'change',
        args: { file_path: 'src/file.ts' },
        result: { content: 'ok', structuredPatch },
      }),
    ),
  );
  fireEvent.click(screen.getByTestId('chat-row-open-file-change'));
  expect(events).toContainEqual(
    expect.objectContaining({ type: 'open-file', path: 'src/file.ts', source: true, line: 41, character: 0 }),
  );
});
