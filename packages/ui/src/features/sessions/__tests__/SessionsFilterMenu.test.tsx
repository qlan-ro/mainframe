/** The sessions filter: one status plus tags that AND together, in a menu that stays open across picks. */
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { TagRegistry } from '@/features/sessions/tags/use-tag-registry';
import { useSessionFilters } from '@/store/session-filters';
import { SessionsFilterMenu } from '../SessionsFilterMenu';

const registry: TagRegistry = {
  tags: [],
  loading: false,
  refresh: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  colorOf: () => 'blue',
};
const show = () => render(<SessionsFilterMenu inUse={['bug', 'urgent']} synthetic={['has-pr']} registry={registry} />);
const button = () => screen.getByTestId('sessions-filter-button');
const selected = () => {
  const { statusFilter, selectedTags, selectedSynthetic } = useSessionFilters.getState();
  return [statusFilter, ...selectedTags, ...selectedSynthetic];
};

beforeEach(() => {
  useSessionFilters.setState({ statusFilter: 'all', selectedTags: new Set(), selectedSynthetic: new Set() });
});

it.each([
  ['nothing', {}, 'Filter sessions'],
  ['a status', { statusFilter: 'needs-you' as const }, 'Filter sessions: Needs you'],
  ['a tag', { selectedTags: new Set(['bug']) }, 'Filter sessions: bug'],
  ['a synthetic kind', { selectedSynthetic: new Set(['has-pr' as const]) }, 'Filter sessions: has-pr'],
  [
    'all three',
    {
      statusFilter: 'running' as const,
      selectedTags: new Set(['bug']),
      selectedSynthetic: new Set(['has-pr' as const]),
    },
    'Filter sessions: Running, bug, has-pr',
  ],
])('names its button after %s, and keeps it on screen while it filters', (what, state, label) => {
  useSessionFilters.setState(state);
  show();
  const filters = what !== 'nothing';
  expect(button()).toHaveAccessibleName(label);
  expect(button().dataset.filtered).toBe(filters ? 'true' : undefined);
  expect(button().classList.contains('opacity-0')).toBe(!filters);
});

it('takes one status and any number of tags without closing, and clears them all', () => {
  show();
  fireEvent.pointerDown(button(), { button: 0 });
  const pick = (id: string) => fireEvent.click(screen.getByTestId(`sessions-${id}`));
  const status = (id: string) => screen.getByTestId(`sessions-status-filter-${id}`).dataset.state;

  expect(screen.getAllByTestId(/^sessions-tag-filter-(?!bar)/).map((item) => item.textContent)).toEqual([
    'bug',
    'urgent',
    'has-pr',
  ]);
  expect(status('all')).toBe('checked');
  pick('status-filter-needs-you');
  expect([status('all'), status('needs-you')]).toEqual(['unchecked', 'checked']);

  pick('tag-filter-urgent');
  pick('tag-filter-bug');
  pick('tag-filter-synthetic-has-pr');
  expect(selected()).toEqual(['needs-you', 'urgent', 'bug', 'has-pr']);
  pick('tag-filter-urgent');
  expect(selected()).toEqual(['needs-you', 'bug', 'has-pr']);

  pick('tag-filter-clear');
  expect(selected()).toEqual(['all']);
});
