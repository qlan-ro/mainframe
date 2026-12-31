import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useProjectsStore } from '@/store/projects';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useSessionFilters } from '@/store/session-filters';
import type { Project } from '@qlan-ro/mainframe-types';
import type { LinkedTreeRow } from '../../../projects/project-tree';
import type { SidebarBot } from '../../../projects/sidebar-bots';
import { storeDeletes, type PendingDelete } from '../../../undo-delete/pending';
import { useLinkedChats } from '../../sidebar/linked-chats';
import { SessionsSection } from '../../SessionsSection';
import { rowItem, SessionRowProviders } from '../../__tests__/session-rows-fixture';
import type { TagRegistry } from '../../tags/use-tag-registry';

vi.mock('../../../projects/bot-directory', () => ({ useOpenBot: () => vi.fn(), useDirectoryEntries: () => new Map() }));
const projects = ['web', 'ledger'].map((id) => ({ id, name: id }) as Project);
function show(ids: string[], bots = new Map<string, SidebarBot[]>()) {
  useProjectsStore.setState({ listed: true, loading: false, projects });
  const items = ids.map((projectId) => rowItem('alpha', { projectId, displayStatus: 'working' }));
  render(
    <SessionRowProviders>
      <SessionsSection
        projects={projects}
        bots={bots}
        groups={[{ label: '', items, depths: {} }]}
        tags={{ registry: {} as TagRegistry, names: [], synthetic: [] }}
      />
    </SessionRowProviders>,
  );
}
afterEach(() => {
  useSessionFilters.getState().clearSessionFilters();
  useSidebarPrefs.setState({ hiddenProjects: [] });
  useLinkedChats.setState({ sources: {} });
  storeDeletes([]);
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

it('counts a bot that matches in a hidden project', async () => {
  useSidebarPrefs.setState({ hiddenProjects: ['ledger'] });
  useSessionFilters.getState().toggleStatus('running');
  const session = { workerId: 'local', item: rowItem('talk', { projectId: 'ledger' }) };
  const finch = { kind: 'bot', key: 'finch', title: 'Finch', face: 'pip', state: 'running', session } as SidebarBot;
  show([], new Map([['ledger', [finch]]]));
  expect(await screen.findByText('1 match, in a hidden project.')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Show ledger' }));
  expect(screen.queryByTestId('sidebar-sessions-empty')).toBeNull();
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

const DELETED = { id: 'd', kind: 'tag', worker: 'local', scope: '', key: 'urgent', title: 'urgent', verb: 'Deleted' };
const deleteTag = () => act(() => storeDeletes([{ ...DELETED, due: Date.now() } as PendingDelete]));
const urgentFilter = () => screen.queryByRole('button', { name: 'Clear filters: urgent' });

it('stops filtering by a tag that is deleted, and filters again after Undo', async () => {
  useSessionFilters.getState().toggleTag('urgent');
  show([]);
  expect(await screen.findByText('No session is tagged urgent.')).toBeVisible();
  deleteTag();
  expect(urgentFilter()).toBeNull();
  expect(screen.queryByText('No session is tagged urgent.')).toBeNull();
  act(() => storeDeletes([]));
  expect(urgentFilter()).toBeVisible();
});

it('still filters by a tag that another worker has', async () => {
  const item = rowItem('beta', { projectId: 'web', tags: ['urgent'] });
  const row = { kind: 'linked', key: 'beta', title: 'beta', state: 'idle', updatedAt: 1, open: () => {} };
  const rows = [{ ...row, session: { workerId: 'attic', item } } as unknown as LinkedTreeRow];
  useLinkedChats.setState({ sources: { attic: { projectId: 'web', rows } } });
  useSessionFilters.getState().toggleTag('urgent');
  show([]);
  expect(await screen.findByRole('button', { name: 'Clear filters: urgent' })).toBeVisible();
  deleteTag();
  expect(urgentFilter()).toBeVisible();
});
