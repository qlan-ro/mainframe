/** The Plan section: one line while folded, every step with its own state once open. */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import type { TodoItem } from '@qlan-ro/mainframe-types';
import { expect, it, vi } from 'vitest';

const session = vi.hoisted(() => ({ todos: [] as TodoItem[] }));
vi.mock('@/store/session-todos', () => ({ useSessionTodos: () => session.todos }));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => ({ chatId: 'chat-9' }) }));

import { PlanSection } from '../PlanSection';

const done = (content: string): TodoItem => ({ content, status: 'completed', activeForm: '' });
const todo = (content: string): TodoItem => ({ content, status: 'pending', activeForm: '' });
const running = (content: string, activeForm = ''): TodoItem => ({ content, status: 'in_progress', activeForm });

function Plan() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button>Previous</button>
      <PlanSection open={open} onToggle={() => setOpen(!open)} />
      <button>Next control</button>
    </>
  );
}
const toggle = () => screen.getByTestId('session-panel-plan-toggle');
const steps = () => screen.queryAllByRole('listitem').map((item) => item.textContent);

it('folds to its count and the step in progress, and opens from the keyboard to a list that takes no focus', async () => {
  const build = running('Build the section', 'Building the section');
  session.todos = [done('Read the plan'), done('Write the tests'), build, todo('Run the suite'), todo('Typecheck')];
  render(<Plan />);
  await userEvent.tab();
  await userEvent.tab();
  expect(screen.getByRole('button', { name: /Plan.*2 of 5.*done/ })).toHaveFocus();
  expect(toggle()).toHaveAttribute('aria-expanded', 'false');
  expect(steps()).toEqual(['In progress: Building the section']);

  await userEvent.keyboard('{Enter}');
  expect(toggle()).toHaveAttribute('aria-expanded', 'true');
  expect(document.getElementById(toggle().getAttribute('aria-controls')!)).toContainElement(screen.getByRole('list'));
  expect(steps()).toEqual([
    'Done: Read the plan',
    'Done: Write the tests',
    'In progress: Building the section',
    'To do: Run the suite',
    'To do: Typecheck',
  ]);
  await userEvent.tab();
  expect(screen.getByRole('button', { name: 'Next control' })).toHaveFocus();
  await userEvent.tab({ shift: true });
  await userEvent.keyboard(' ');
  expect(toggle()).toHaveAttribute('aria-expanded', 'false');
  expect(toggle()).toHaveFocus();
});

it('shows the next step while none is in progress, steps that finish out of order, a finished plan, or nothing', async () => {
  const cases: [TodoItem[], string, string[]][] = [
    [[done('One'), todo('Two')], 'Next: Two', ['Done: One', 'Next: Two']],
    [
      [running('One'), done('Two'), todo('Three')],
      'In progress: One',
      ['In progress: One', 'Done: Two', 'To do: Three'],
    ],
    [[done('One'), done('Two')], 'All 2 steps done', ['Done: One', 'Done: Two']],
  ];
  for (const [todos, folded, open] of cases) {
    session.todos = todos;
    const { unmount } = render(<Plan />);
    expect(screen.getByTestId('session-panel-plan').textContent).toMatch(new RegExp(`${folded}$`));
    expect(document.querySelectorAll('.animate-spin')).toHaveLength(folded.startsWith('In progress') ? 1 : 0);
    await userEvent.click(toggle());
    expect(steps()).toEqual(open);
    unmount();
  }
  session.todos = [];
  render(<Plan />);
  expect(screen.queryByTestId('session-panel-plan')).toBeNull();
});
