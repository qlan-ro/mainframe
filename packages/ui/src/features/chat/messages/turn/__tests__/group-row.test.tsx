// @vitest-environment jsdom
/**
 * A folded run of calls (`GroupRow`), as the Codex desktop app draws an activity group: one muted line, the first
 * category's icon, past-tense phrases and no count; the whole row opens it, and its chevron follows the label.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { TurnFixture, assistant, bash, text, tool, user } from './fixtures';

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

const read = (id: string) => tool({ toolCallId: id, args: { file_path: `/src/${id}.ts` } });
const mcp = (id: string) => tool({ toolCallId: id, toolName: 'mcp__linear__get_issue', args: { id } });
const show = (calls: Parameters<typeof assistant>[0]) =>
  render(<TurnFixture rootId={`group-${roots}`} messages={[user('Hi'), assistant([...calls, text('Done.')], 'a')]} />);

it('says what the run did on one left-aligned line, with no count, and the chevron right after the label', () => {
  show([bash('b', 'pnpm test'), read('r1')]);
  const toggle = screen.getByTestId('chat-step-group-b-toggle');
  expect(toggle).toHaveAccessibleName('Read files, ran a command');
  const group = screen.getByTestId('chat-step-group-b');
  expect(group).not.toHaveTextContent(/\d+ steps?/);
  expect(screen.queryByTestId('chat-step-group-b-receipt')).toBeNull();
  // The chevron follows the label, shown on hover or once open, and is not at the row's far end.
  const chevron = within(group).getByTestId('row-inline-chevron');
  expect(chevron).toHaveClass('opacity-0', 'group-hover/row:opacity-100');
  expect(chevron.previousElementSibling).toHaveTextContent('Read files, ran a command');
  expect(chevron.nextElementSibling).toHaveClass('flex-1');
});

it('opens from anywhere on the row, listing its steps', () => {
  show([bash('b', 'pnpm test'), read('r1')]);
  expect(screen.queryByTestId('chat-row-r1')).toBeNull();
  fireEvent.click(screen.getByTestId('chat-step-group-b-toggle'));
  expect(screen.getByTestId('chat-step-group-b-toggle')).toHaveAttribute('aria-expanded', 'true');
  expect(within(screen.getByTestId('chat-step-group-b')).getByTestId('row-inline-chevron')).toHaveClass(
    'rotate-90',
    'opacity-100',
  );
  expect(screen.getByTestId('chat-row-b')).toBeVisible();
  expect(screen.getByTestId('chat-row-r1')).toBeVisible();
});

it('folds repeated calls of one integration tool inside the run, with their own count', () => {
  show([mcp('m1'), mcp('m2'), mcp('m3'), bash('b', 'ls')]);
  expect(screen.getByTestId('chat-step-group-m1-toggle')).toHaveAccessibleName('Used Linear, ran a command');
  fireEvent.click(screen.getByTestId('chat-step-group-m1-toggle'));
  const repeated = screen.getByTestId('chat-step-repeat-m1');
  expect(screen.getByTestId('chat-step-repeat-m1-receipt')).toHaveTextContent('3 calls');
  expect(within(repeated).queryByTestId('chat-row-m2')).toBeNull();
  fireEvent.click(screen.getByTestId('chat-step-repeat-m1-toggle'));
  expect(within(repeated).getByTestId('chat-row-m2')).toBeVisible();
  expect(screen.getByTestId('chat-row-b')).toBeVisible();
});
