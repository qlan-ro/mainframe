/** The View popover: what the sidebar shows, in one place that stays open across picks. */
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Project } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { TagRegistry } from '@/features/sessions/tags/use-tag-registry';
import { useSessionFilters } from '@/store/session-filters';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useOverlaysStore } from '@/store/overlays';
import { ViewMenu } from '../ViewMenu';

vi.mock('../../runtime/daemon-port-context', () => ({ useDaemonPort: () => 1 }));
vi.mock('../../ImportSessionsDialog', () => ({
  ImportSessionsDialog: ({ open }: { open: boolean }) => (open ? <p>import</p> : null),
}));

const projects = ['web', 'api', 'docs'].map((id) => ({ id, name: id }) as Project);
const registry = { colorOf: () => 'blue' } as unknown as TagRegistry;
const show = () =>
  render(
    <TooltipProvider>
      <ViewMenu projects={projects} tags={{ names: ['bug', 'urgent'], synthetic: ['has-pr'], registry }} />
    </TooltipProvider>,
  );
const button = () => screen.getByTestId('sidebar-view');
const pick = (id: string) => fireEvent.click(screen.getByTestId(id));
const hidden = () => [...useSidebarPrefs.getState().hiddenProjects].sort();
const filters = () => {
  const { statuses, selectedTags, selectedSynthetic } = useSessionFilters.getState();
  return [...statuses, ...selectedTags, ...selectedSynthetic];
};

beforeEach(() => {
  useSidebarPrefs.setState({ hiddenProjects: [], pinnedProjects: [], activityInFolded: true });
  useSessionFilters.setState({
    statuses: new Set(),
    selectedTags: new Set(),
    selectedSynthetic: new Set(),
    groupBy: 'project',
  });
});

it('says what the sidebar leaves out, from its own button', () => {
  useSidebarPrefs.setState({ hiddenProjects: ['api', 'removed-elsewhere'] });
  useSessionFilters.setState({ statuses: new Set(['needs-you']) });
  show();
  expect(button()).toHaveAccessibleName('View: 2 of 3 projects shown, sessions filtered');
  expect(button()).toHaveAttribute('data-filtered', 'true');
});

it('hides and shows projects one by one or together, and leaves another worker’s choices alone', () => {
  useSidebarPrefs.setState({ hiddenProjects: ['elsewhere'], pinnedProjects: ['docs'] });
  show();
  expect(button()).not.toHaveAttribute('data-filtered');
  fireEvent.click(button());
  const boxes = screen.getAllByRole('checkbox').map((box) => box.dataset.testid);
  expect(boxes).toEqual(['sidebar-view-project-docs', 'sidebar-view-project-web', 'sidebar-view-project-api']);

  pick('sidebar-view-project-web');
  expect(hidden()).toEqual(['elsewhere', 'web']);
  pick('sidebar-view-hide-all');
  expect(hidden()).toEqual(['api', 'docs', 'elsewhere', 'web']);
  pick('sidebar-view-show-all');
  expect(hidden()).toEqual(['elsewhere']);

  pick('sidebar-view-activity');
  expect(useSidebarPrefs.getState().activityInFolded).toBe(false);
});

it('takes any number of tags without closing, and clears every session filter at once', () => {
  useSessionFilters.setState({ statuses: new Set(['running']) });
  show();
  fireEvent.click(button());
  pick('sessions-tag-filter-urgent');
  pick('sessions-tag-filter-bug');
  pick('sessions-tag-filter-synthetic-has-pr');
  expect(filters()).toEqual(['running', 'urgent', 'bug', 'has-pr']);
  pick('sessions-tag-filter-urgent');
  expect(filters()).toEqual(['running', 'bug', 'has-pr']);
  pick('sessions-tag-filter-clear');
  expect(filters()).toEqual([]);
  expect(screen.queryByTestId('sessions-tag-filter-clear')).toBeNull();
});

it('shows the folded activity switch only for project grouping', () => {
  useSessionFilters.setState({ groupBy: 'status' });
  show();
  fireEvent.click(button());
  expect(screen.getByTestId('sessions-group')).toHaveTextContent('Status');
  expect(screen.queryByTestId('sidebar-view-activity')).toBeNull();
});

it.each([
  ['archived', 'sessions-more-archived'],
  ['import', 'sessions-more-import'],
])('closes for the %s dialog', (dialog, id) => {
  show();
  fireEvent.click(button());
  pick(id);
  if (dialog === 'archived')
    expect(useOverlaysStore.getState()).toMatchObject({ paletteOpen: true, paletteScope: 'archived' });
  else expect(screen.getByText(dialog)).toBeInTheDocument();
  expect(screen.queryByTestId('sidebar-view-menu')).toBeNull();
});

it('keeps both state buttons pressed until cleared', () => {
  show();
  fireEvent.click(button());
  pick('sessions-status-filter-needs-you');
  pick('sessions-status-filter-unread');
  for (const name of ['Needs you', 'Unread']) {
    expect(screen.getByRole('button', { name: new RegExp(name), pressed: true })).toBeVisible();
  }
  expect(screen.getByText('Has a PR')).toBeVisible();
});
