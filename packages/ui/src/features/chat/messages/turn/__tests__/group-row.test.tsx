// @vitest-environment jsdom
/**
 * A folded run of calls (`GroupRow`), as the Codex desktop app draws an activity group: one muted line, the first
 * category's icon, past-tense phrases and no count; the whole row opens it, and its chevron follows the label.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { TurnFixture, assistant, bash, failed, running, text, tool, user } from './fixtures';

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
