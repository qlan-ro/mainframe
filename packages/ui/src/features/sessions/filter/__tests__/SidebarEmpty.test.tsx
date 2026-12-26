import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useProjectsStore } from '@/store/projects';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useSessionFilters } from '@/store/session-filters';
import type { Project } from '@qlan-ro/mainframe-types';
import { SessionsSection } from '../../SessionsSection';
import { rowItem, SessionRowProviders } from '../../__tests__/session-rows-fixture';
import type { TagRegistry } from '../../tags/use-tag-registry';

vi.mock('../../../projects/bot-directory', () => ({ useOpenBot: () => vi.fn(), useDirectoryEntries: () => new Map() }));
const projects = ['web', 'ledger'].map((id) => ({ id, name: id }) as Project);
function show(ids: string[]) {
  useProjectsStore.setState({ listed: true, loading: false, projects });
  const items = ids.map((projectId) => rowItem('alpha', { projectId, displayStatus: 'working' }));
  render(
    <SessionRowProviders>
      <SessionsSection
        projects={projects}
        groups={[{ label: '', items, depths: {} }]}
        tags={{ registry: {} as TagRegistry, names: [], synthetic: [] }}
      />
    </SessionRowProviders>,
  );
}
afterEach(() => {
  useSessionFilters.getState().clearSessionFilters();
  useSidebarPrefs.setState({ hiddenProjects: [] });
});

it('reveals only the project with a match and keeps the filter', async () => {
  useSidebarPrefs.setState({ hiddenProjects: ['web', 'ledger'] });
  useSessionFilters.getState().toggleStatus('running');
  show(['ledger']);
  expect(await screen.findByText('1 match, in a hidden project.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Show ledger' }));
  expect(screen.getByTestId('sidebar-projects-tally')).toHaveTextContent('1 of 2');
  expect(screen.getByRole('button', { name: 'Clear filters: Running' })).toBeVisible();
});

it('names both filters and clears them from the heading', async () => {
  useSessionFilters.getState().toggleStatus('running');
  useSessionFilters.getState().toggleTag('urgent');
  show([]);
  expect(await screen.findByText('No running session is tagged urgent.')).toBeVisible();
  fireEvent.click(screen.getByTestId('sidebar-filter-clear'));
  expect(screen.queryByTestId('sidebar-sessions-empty')).toBeNull();
});

it('brings back all hidden projects in one click', async () => {
  useSidebarPrefs.setState({ hiddenProjects: ['web', 'ledger'] });
  show([]);
  expect(await screen.findByText('All 2 projects are hidden.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
  expect(screen.queryByTestId('sidebar-projects-tally')).toBeNull();
  expect(screen.queryByTestId('sidebar-sessions-empty')).toBeNull();
});
