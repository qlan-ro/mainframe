/** AutomationsSidebarList — the sidebar's Automations view: "New automation" plus one row per automation. */
import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SidebarProvider } from '@/components/ui/sidebar';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';

import { createFakeGateway } from '../../data/__tests__/fake-gateway';
import { useAutomationsNav } from '../../data/use-automations-nav';
import { useAutomationsStore } from '../../data/use-automations-store';
import type { AutomationSummary } from '../../contract';
import { AutomationsSidebarList } from '../AutomationsSidebarList';

const local = vi.hoisted(() => ({ projects: [] as { id: string; name: string }[] }));
vi.mock('@/features/sessions/use-projects', () => ({ useProjects: () => local }));

function automation(id: string, name: string): AutomationSummary {
  const definition = { triggers: [], steps: [] };
  return { id, name, scope: 'global', projectId: null, enabled: true, definition, createdAt: 1, updatedAt: 1 };
}

type NavState = ReturnType<typeof useAutomationsNav.getState>;

function mountList(nav: Partial<NavState> = {}) {
  useAutomationsNav.setState({
    editorTarget: null,
    describeOpen: false,
    detailsAutomationId: null,
    selectedRunId: null,
    ...nav,
  });
  render(
    <DaemonPortProvider port={0}>
      <SidebarProvider>
        <AutomationsSidebarList />
      </SidebarProvider>
    </DaemonPortProvider>,
  );
}

async function renderList(nav?: Partial<NavState>) {
  mountList(nav);
  return screen.findAllByTestId(/^automations-sidebar-row-a/);
}

beforeEach(() => {
  local.projects = [];
  useAutomationsStore.setState({
    libraries: {},
    interactions: [],
    gateway: createFakeGateway({
      listAutomations: async () => [automation('a1', 'Daily standup'), automation('a2', 'Nightly backup')],
      listRuns: async (automationId) =>
        automationId === 'a1'
          ? [
              {
                id: 'r1',
                automationId,
                status: 'succeeded',
                trigger: { kind: 'manual' },
                startedAt: Date.now() - 5.5 * 60_000,
                finishedAt: null,
                error: null,
              },
            ]
          : [],
    }),
  });
});

it('"New automation" opens the editor on a new draft', async () => {
  await renderList();
  const button = screen.getByTestId('automations-sidebar-new');
  expect(button).toHaveTextContent('New automation');
  await userEvent.click(button);
  expect(useAutomationsNav.getState().editorTarget).toEqual({ mode: 'new' });
});

it('shows each name with its last run, and a row click opens its details', async () => {
  const rows = await renderList();
  expect(rows.map((row) => row.textContent)).toEqual(['Daily standup5m', 'Nightly backup—']);
  await userEvent.click(rows[1]!);
  expect(useAutomationsNav.getState().detailsAutomationId).toBe('a2');
});

it('says a failed load failed, never that there are none, and Retry reads the list again', async () => {
  const listAutomations = vi
    .fn()
    .mockRejectedValueOnce(new Error('Daemon is down'))
    .mockResolvedValue([automation('a1', 'Daily standup')]);
  useAutomationsStore.setState({ gateway: createFakeGateway({ listAutomations }) });
  mountList();
  expect(screen.getByTestId('automations-sidebar-loading')).toBeInTheDocument();
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t load automations.Daemon is down');
  expect(screen.queryByTestId('automations-sidebar-empty')).not.toBeInTheDocument();
  await userEvent.click(screen.getByTestId('automations-sidebar-retry'));
  expect(await screen.findByTestId('automations-sidebar-row-a1')).toBeInTheDocument();
});

it.each<[string, Partial<NavState>, string[]]>([
  ['the open automation', { detailsAutomationId: 'a1' }, ['true', 'false']],
  [
    'the automation being edited',
    { detailsAutomationId: 'a1', editorTarget: { mode: 'edit', automationId: 'a1' } },
    ['true', 'false'],
  ],
  ['nothing under a new draft', { detailsAutomationId: 'a1', editorTarget: { mode: 'new' } }, ['false', 'false']],
  ['nothing under Describe', { detailsAutomationId: 'a1', describeOpen: true }, ['false', 'false']],
])('highlights %s', async (_name, nav, pressed) => {
  const rows = await renderList(nav);
  expect(rows.map((row) => row.getAttribute('aria-pressed'))).toEqual(pressed);
});

it.each([
  [1, 0],
  [2, 1],
])('with %i projects, %i of the rows says its project', async (count, badges) => {
  local.projects = [
    { id: 'p1', name: 'Mainframe' },
    { id: 'p2', name: 'Sidecar' },
  ].slice(0, count);
  const inProject: AutomationSummary = { ...automation('a1', 'Daily standup'), scope: 'project', projectId: 'p1' };
  useAutomationsStore.setState({
    gateway: createFakeGateway({ listAutomations: async () => [inProject, automation('a2', 'Everywhere')] }),
  });
  await renderList();
  expect(screen.queryAllByTestId(/^automations-sidebar-row-project-/)).toHaveLength(badges);
});
