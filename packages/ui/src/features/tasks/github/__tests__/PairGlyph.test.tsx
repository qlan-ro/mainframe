// Amber is asserted via data-amber, not a Tailwind class.
import { TooltipProvider } from '@/components/ui/tooltip';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Todo } from '@/lib/api/todos';
import type { Pair } from '@/lib/api/todos-github';

const TODO: Todo = {
  id: 'todo-a',
  number: 285,
  project_id: 'proj-abc',
  title: 'Fix the login bug',
  body: 'Steps to reproduce...',
  status: 'open',
  type: 'bug',
  priority: 'medium',
  labels: [],
  assignees: [],
  dependencies: [],
  order_index: 0,
  created_at: '2026-07-01T00:00:00.000Z',
  updated_at: '2026-07-01T00:00:00.000Z',
};

const PAIR_FIXTURE = (overrides: Partial<Pair>): Pair => ({
  todoId: TODO.id,
  todoNumber: TODO.number,
  issueNumber: 219,
  issueUrl: 'https://github.com/qlan-ro/mainframe/issues/219',
  pairState: 'clean',
  stateReason: null,
  ...overrides,
});

const openDialog = vi.fn();

let pairs: Record<string, Pair>;

vi.mock('../use-github-sync-store', () => ({
  useGitHubSyncStore: () => ({ pairs, openDialog }),
}));

const { PairGlyph } = await import('../PairGlyph');

beforeEach(() => {
  vi.clearAllMocks();
  pairs = {};
});

function renderGlyph() {
  render(
    <TooltipProvider>
      <PairGlyph todo={TODO} />
    </TooltipProvider>,
  );
}

const amber = (testId: string) => screen.getByTestId(testId).getAttribute('data-amber') === 'true';

describe('PairGlyph', () => {
  it('unpaired: a non-amber publish button that opens the publish dialog for this todo', async () => {
    renderGlyph();
    expect(screen.queryByTestId('tasks-card-pair-285')).toBeNull();
    expect(amber('tasks-card-publish-285')).toBe(false);
    await userEvent.click(screen.getByTestId('tasks-card-publish-285'));
    expect(openDialog).toHaveBeenCalledWith({ kind: 'publish', todo: TODO });
  });

  it.each<[Pair['pairState'], string | null, boolean]>([
    ['clean', null, false],
    ['overwritten', null, true],
    ['errored', 'issue fetch failed: 502', true],
    ['remotely-unlinked', 'issue not found', true],
  ])('paired %s shows the issue number, amber=%s', (pairState, stateReason, isAmber) => {
    pairs = { [TODO.id]: PAIR_FIXTURE({ pairState, stateReason }) };
    renderGlyph();
    expect(screen.getByTestId('tasks-card-pair-285').textContent).toContain('219');
    expect(amber('tasks-card-pair-285')).toBe(isAmber);
  });

  it('an overwritten pair opens the report when clicked', async () => {
    pairs = { [TODO.id]: PAIR_FIXTURE({ pairState: 'overwritten' }) };
    renderGlyph();
    await userEvent.click(screen.getByTestId('tasks-card-pair-285'));
    expect(openDialog).toHaveBeenCalledWith({ kind: 'report' });
  });
});
