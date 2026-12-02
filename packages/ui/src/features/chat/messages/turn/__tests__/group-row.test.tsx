// @vitest-environment jsdom
/**
 * A folded run of calls (`GroupRow`), as the Codex desktop app draws an activity group: one muted line, the first
 * category's icon, past-tense phrases and no count; the whole row opens it, and its chevron follows the label.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { TurnFixture, assistant, bash, denied, failed, running, text, tool, user } from './fixtures';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));

let roots = 0;
beforeEach(() => {
  roots++;
  useUiPrefs.setState({ finishedWork: 'open' });
});

const read = (id: string, overrides = {}) =>
  tool({ toolCallId: id, args: { file_path: `/src/${id}.ts` }, ...overrides });
const mcp = (id: string) => tool({ toolCallId: id, toolName: 'mcp__linear__get_issue', args: { id } });
const show = (calls: Parameters<typeof assistant>[0]) =>
  render(<TurnFixture rootId={`group-${roots}`} messages={[user('Hi'), assistant([...calls, text('Done.')], 'a')]} />);

it('counts what the run did by kind on one Trace line, with Trace’s chevron right after the words', () => {
  show([bash('b', 'pnpm test'), read('r1')]);
  const toggle = screen.getByTestId('chat-step-group-b-toggle');
  expect(toggle).toHaveAccessibleName('Done: Read 1 file, ran 1 command');
  expect(toggle).toHaveAttribute('data-slot', 'trace-collapsible-trigger');
  expect(screen.queryByTestId('chat-step-group-b-receipt')).toBeNull();
  // The chevron follows the words, inside the trigger.
  const line = toggle.querySelector('[data-slot="trace-line"]')!;
  expect(line.nextElementSibling).toHaveAttribute('data-slot', 'trace-icon');
  expect(line.nextElementSibling!.querySelector('.lucide-chevron-right')).not.toBeNull();
});

it('says how many of its calls failed, in the fail tone, and announces the failure', () => {
  show([bash('b', 'node --version'), bash('c', 'pnpm --version', failed)]);
  const toggle = screen.getByTestId('chat-step-group-b-toggle');
  expect(toggle).toHaveAccessibleName('Failed: Ran 2 commands, 1 failed');
  expect(toggle.querySelector('[data-slot="trace-line"]')).toHaveAttribute('data-status', 'error');
});

it('counts a denied call beside the failures, never as one: no fail tone, and the row inside reads “Denied …”', () => {
  show([bash('b', 'node --version'), bash('c', 'rm -rf build', denied)]);
  const toggle = screen.getByTestId('chat-step-group-b-toggle');
  expect(toggle).toHaveAccessibleName('Done: Ran 2 commands, 1 denied');
  expect(toggle.querySelector('[data-slot="trace-line"]')).not.toHaveAttribute('data-status');
  fireEvent.click(toggle);
  const row = screen.getByTestId('chat-row-c-toggle');
  expect(row).toHaveAccessibleName('Denied running rm -rf build');
  expect(row.querySelector('[data-slot="trace-line"]')).not.toHaveAttribute('data-status');
  expect(within(row).queryByText('Failed')).toBeNull();
});

it('offers no diff for a denied edit: the change never happened', () => {
  const edit = (id: string, more = {}) =>
    tool({
      toolCallId: id,
      toolName: 'Edit',
      args: { file_path: `/src/${id}.ts`, old_string: 'a', new_string: 'b' },
      ...more,
    });
  show([edit('e1'), edit('e2', denied)]);
  const toggle = screen.getByTestId('chat-step-group-e1-toggle');
  expect(toggle).toHaveAccessibleName('Done: Edited 2 files, 1 denied');
  fireEvent.click(toggle);
  expect(screen.getByTestId('chat-row-e2-toggle')).toHaveAccessibleName(/^Denied editing .*e2\.ts$/);
  expect(screen.getByTestId('chat-row-open-diff-e1')).toBeInTheDocument();
  expect(screen.queryByTestId('chat-row-open-diff-e2')).toBeNull();
});

it('opens a denied edit on why it never ran, never on the change it proposed', () => {
  // A declined Codex patch still carries the proposed hunk, and its result once said "OK".
  const hunk = { oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ['-a', '+b'] };
  const refusal = 'The user declined this, so it never ran.';
  show([
    tool({
      toolCallId: 'e1',
      toolName: 'Edit',
      args: { file_path: '/src/e1.ts', old_string: 'a', new_string: 'b' },
      ...denied,
      result: { content: refusal, structuredPatch: [hunk] },
    }),
  ]);
  fireEvent.click(screen.getByTestId('chat-row-e1-toggle'));
  const body = screen.getByTestId('chat-row-e1-body');
  expect(within(body).queryByTestId('chat-edit-diff')).toBeNull();
  expect(within(body).queryByTestId('chat-write-code')).toBeNull();
  const reason = within(body).getByTestId('chat-tool-denied');
  expect(reason).toHaveTextContent(refusal);
  expect(within(body).queryByTestId('chat-tool-error')).toBeNull();
});

it('keeps a failure’s tone while a later call runs, sweeping and saying it runs, then settles as failed', () => {
  const turn = (calls: Parameters<typeof assistant>[0], live: boolean) => (
    <TurnFixture
      rootId={`group-${roots}`}
      messages={[user('Hi'), assistant(calls, 'a', live ? { running: true } : undefined)]}
      isRunning={live}
    />
  );
  const lint = bash('b', 'pnpm lint', failed);
  const view = render(turn([lint, read('r1', running)], true));
  const toggle = screen.getByTestId('chat-step-group-b-toggle');
  const line = toggle.querySelector('[data-slot="trace-line"]')!;
  expect(toggle).toHaveAccessibleName(/^Running: Reading .*r1\.ts\s*1 failed$/);
  expect(line).toHaveAttribute('data-status', 'error');
  expect(line.querySelector('[data-slot="trace-title"]')).toHaveClass('shimmer');
  view.rerender(turn([lint, read('r1'), text('Done.')], false));
  expect(toggle).toHaveAccessibleName('Failed: Read 1 file, ran 1 command, 1 failed');
  expect(line).toHaveAttribute('data-status', 'error');
  expect(line.querySelector('[data-slot="trace-title"]')).not.toHaveClass('shimmer');
});

it('opens from its trigger, listing its steps under Trace’s guide line', () => {
  show([bash('b', 'pnpm test'), read('r1')]);
  expect(screen.queryByTestId('chat-row-r1')).toBeNull();
  fireEvent.click(screen.getByTestId('chat-step-group-b-toggle'));
  expect(screen.getByTestId('chat-step-group-b-toggle')).toHaveAttribute('aria-expanded', 'true');
  const body = screen.getByTestId('chat-step-group-b-body');
  expect(body.querySelector('[data-slot="trace-collapsible-content-inner"]')).toHaveClass('border-l');
  expect(screen.getByTestId('chat-row-b')).toBeVisible();
  expect(screen.getByTestId('chat-row-r1')).toBeVisible();
});

it('folds repeated calls of one integration tool inside the run, with their own count', () => {
  show([mcp('m1'), mcp('m2'), mcp('m3'), bash('b', 'ls')]);
  expect(screen.getByTestId('chat-step-group-m1-toggle')).toHaveAccessibleName(
    'Done: Ran 1 command, called Linear 3 times',
  );
  fireEvent.click(screen.getByTestId('chat-step-group-m1-toggle'));
  const repeated = screen.getByTestId('chat-step-repeat-m1');
  expect(screen.getByTestId('chat-step-repeat-m1-receipt')).toHaveTextContent('3 calls');
  expect(within(repeated).queryByTestId('chat-row-m2')).toBeNull();
  fireEvent.click(screen.getByTestId('chat-step-repeat-m1-toggle'));
  expect(within(repeated).getByTestId('chat-row-m2')).toBeVisible();
  expect(screen.getByTestId('chat-row-b')).toBeVisible();
});

it('draws Trace’s guide line beside a list of steps, never beside a code body', () => {
  show([bash('b', 'pnpm test'), read('r1', { result: 'export const a = 1;\n' })]);
  fireEvent.click(screen.getByTestId('chat-step-group-b-toggle'));
  fireEvent.click(screen.getByTestId('chat-row-r1-toggle'));
  const inner = (testId: string) =>
    screen.getByTestId(testId).querySelector(':scope > [data-slot="trace-collapsible-content-inner"]')!;
  // The group's steps hang off the guide line.
  expect(inner('chat-step-group-b-body')).toHaveClass('border-l');
  // The Read row's Code Block has its own border: nothing beside it, at the same indent.
  expect(within(inner('chat-row-r1-body') as HTMLElement).getByTestId('read-card-code-preview')).toBeInTheDocument();
  expect(inner('chat-row-r1-body')).not.toHaveClass('border-l');
  expect(inner('chat-row-r1-body')).toHaveClass('ml-2', 'pl-4');
});

it.each([
  ['Run the UI tests', 'Run the UI tests', 'Run the UI tests', undefined],
  [undefined, 'Running pnpm test', 'Ran pnpm test', undefined],
  ['Run the UI tests', 'Run the UI tests', 'Run the UI tests', { codex: { commandActions: [] } }],
])('uses the shell description when available (%s)', (description, liveTitle, settledTitle, providerMetadata) => {
  const turn = (live: boolean) => (
    <TurnFixture
      rootId={`group-${roots}`}
      messages={[
        user('Check the UI'),
        assistant(
          [
            read('r1'),
            bash('b', 'pnpm test', {
              ...(live ? running : {}),
              args: { command: 'pnpm test', ...(description && { description }) },
              providerMetadata,
            }),
            ...(live ? [] : [text('Done.')]),
          ],
          'a',
          live ? { running: true } : undefined,
        ),
      ]}
      isRunning={live}
    />
  );
  const view = render(turn(true));
  const group = screen.getByTestId('chat-step-group-r1-toggle');
  expect(group.querySelector('[data-slot="trace-title"]')?.textContent).toBe(liveTitle);
  fireEvent.click(group);
  const step = screen.getByTestId('chat-row-b-toggle');
  expect(step.querySelector('[data-slot="trace-title"]')?.textContent).toBe(liveTitle);
  fireEvent.click(step);
  expect(screen.getByTestId('chat-row-b-body')).toHaveTextContent('pnpm test');

  view.rerender(turn(false));
  expect(group).toHaveTextContent('Read 1 file, ran 1 command');
  expect(screen.getByTestId('chat-row-b-toggle')).toHaveTextContent(settledTitle);
});

it('uses the Codex read action in the running group and step', () => {
  const command = bash('b', 'sed -n 1,9p src/a.rs', {
    ...running,
    providerMetadata: {
      codex: { commandActions: [{ type: 'read', command: 'sed', name: 'a.rs', path: 'src/a.rs' }] },
    },
  });
  render(
    <TurnFixture
      rootId={`group-${roots}`}
      messages={[user('Inspect the source'), assistant([read('r1'), command], 'a', { running: true })]}
      isRunning
    />,
  );
  const group = screen.getByTestId('chat-step-group-r1-toggle');
  expect(group).toHaveTextContent('Reading src/a.rs');
  fireEvent.click(group);
  expect(screen.getByTestId('chat-row-b-toggle')).toHaveTextContent('Reading src/a.rs');
});
