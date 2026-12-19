/** The project scope strip over the real session-filter store. */
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Project } from '@qlan-ro/mainframe-types';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useSessionFilters } from '@/store/session-filters';
import { DaemonPortProvider } from '../runtime/daemon-port-context';

const fake = vi.hoisted(() => ({
  projects: [] as Project[],
  threadItems: [] as { id: string; status: string; custom: { projectId: string; updatedAt: number } }[],
  remove: vi.fn(),
}));
vi.mock('../use-projects', () => ({ useProjects: () => ({ projects: fake.projects }) }));
vi.mock('@/features/projects/bot-directory', () => ({ useOpenBot: () => vi.fn() }));
vi.mock('../use-remove-project', () => ({ useRemoveProject: () => fake.remove }));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (s: unknown) => unknown) => select({ threads: { threadItems: fake.threadItems } }),
}));

import { SidebarScopeStrip } from '../SidebarScopeStrip';

const projects = (count: number): Project[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `p${i}`,
    name: `Project ${i}`,
    path: `/p${i}`,
    createdAt: '',
    lastOpenedAt: '',
  }));
const avatar = (id: string) => screen.getByTestId(`sessions-scope-avatar-${id}`);
const order = () =>
  screen
    .getAllByTestId(/^sessions-scope-avatar-/)
    .map((el) => el.dataset.testid!.replace('sessions-scope-avatar-', ''));
const scope = () => [...useSessionFilters.getState().filterProjectIds].sort();

function show(count: number, scoped: string[] = []) {
  fake.projects = projects(count);
  useSessionFilters.setState({ filterProjectIds: new Set(scoped) });
  return render(
    <DaemonPortProvider port={42000}>
      <TooltipProvider>
        <SidebarScopeStrip />
      </TooltipProvider>
    </DaemonPortProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  fake.threadItems = [];
});
afterEach(() => {
  vi.useRealTimers();
});

it('leads with the projects in scope, then the most recently used', () => {
  fake.threadItems = [
    { id: 's0', status: 'regular', custom: { projectId: 'p0', updatedAt: 100 } },
    { id: 's1', status: 'regular', custom: { projectId: 'p1', updatedAt: 500 } },
    { id: 's2', status: 'regular', custom: { projectId: 'p2', updatedAt: 900 } },
  ];
  show(3);
  expect(order()).toEqual(['p2', 'p1', 'p0']);

  act(() => useSessionFilters.setState({ filterProjectIds: new Set(['p0']) }));
  expect(order()).toEqual(['p0', 'p2', 'p1']);
  expect(avatar('p0')).toHaveAttribute('aria-pressed', 'true');
  expect(avatar('p2')).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getAllByTestId('project-avatar-check')).toHaveLength(1);
});

it('toggles a project in and out on a click, and leaves it alone in scope on an option-click', () => {
  show(3);
  fireEvent.click(avatar('p0'));
  fireEvent.click(avatar('p1'));
  expect(scope()).toEqual(['p0', 'p1']);
  fireEvent.click(avatar('p0'));
  expect(scope()).toEqual(['p1']);
  fireEvent.click(avatar('p2'), { altKey: true });
  expect(scope()).toEqual(['p2']);
});

it('moves between avatars with the arrows, and toggles with Space', async () => {
  const user = userEvent.setup();
  show(3);
  act(() => avatar('p0').focus());
  await user.keyboard('{ArrowRight}');
  expect(avatar('p1')).toHaveFocus();
  await user.keyboard('{ArrowLeft}');
  expect(avatar('p0')).toHaveFocus();
  await user.keyboard(' ');
  expect(scope()).toEqual(['p0']);
});

it('collapses past four avatars, and unstacks only while the avatars are hovered', () => {
  vi.useFakeTimers();
  const { unmount } = show(4);
  expect(screen.queryByTestId('sessions-scope-more')).toBeNull();
  unmount();

  show(8, ['p6', 'p7']);
  expect(order()).toEqual(['p6', 'p7', 'p0', 'p1']);
  expect(screen.getByTestId('sessions-scope-more')).toHaveTextContent('+4');

  fireEvent.pointerEnter(screen.getByTestId('sessions-scope-summary'));
  act(() => vi.advanceTimersByTime(500));
  expect(order()).toHaveLength(4);
  expect(screen.getByTestId('sessions-scope-label')).toHaveTextContent('2 projects');

  fireEvent.pointerEnter(screen.getByTestId('sessions-scope-avatars'));
  // A click that lands right away still hits the stacked avatar it aimed at.
  expect(order()).toHaveLength(4);
  act(() => vi.advanceTimersByTime(150));
  expect(order()).toHaveLength(8);
  expect(screen.queryByTestId('sessions-scope-more')).toBeNull();
  expect(screen.queryByTestId('sessions-scope-label')).toBeNull();
});

it('opens the name-first create dialog from "+", and removes a project from its context menu', () => {
  show(2);
  expect(screen.getByTestId('sessions-scope-add')).toHaveAttribute('data-tut', 'add-project');
  fireEvent.click(screen.getByTestId('sessions-scope-add'));
  expect(screen.getByRole('dialog', { name: 'Add project' })).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('project-cancel'));

  fireEvent.contextMenu(avatar('p1'));
  fireEvent.click(screen.getByTestId('sidebar-project-remove-p1'));
  expect(fake.remove).toHaveBeenCalledExactlyOnceWith(fake.projects[1]);
});
