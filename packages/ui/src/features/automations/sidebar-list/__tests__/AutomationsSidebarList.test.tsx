/** AutomationsSidebarList — the sidebar's Automations view: "New automation" plus one row per automation. */
import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SidebarProvider } from '@/components/ui/sidebar';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';

// SidebarScopeStrip (rendered in the header) reads the project list and owns
// a remove-project action, both of which reach the daemon port — stub the
// list (fast, no network) and supply a provider for the rest.
vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ projects: [], loading: false, reloadProjects: vi.fn(), removeProjectFromList: vi.fn() }),
}));
// It also orders the projects by session activity, read from the assistant-ui runtime.
vi.mock('@assistant-ui/react', () => {
  const threadItems: never[] = [];
  return {
    useAuiState: (sel: (s: { threads: { threadItems: never[] } }) => unknown) => sel({ threads: { threadItems } }),
  };
});
import { createFakeGateway } from '../../data/__tests__/fake-gateway';
import { useAutomationsNav } from '../../data/use-automations-nav';
import { useAutomationsStore } from '../../data/use-automations-store';
import { useSessionFilters } from '@/store/session-filters';
import type { AutomationSummary } from '../../contract';
import { AutomationsSidebarList } from '../AutomationsSidebarList';

function automation(id: string, name: string): AutomationSummary {
  const definition = { triggers: [], steps: [] };
  return { id, name, scope: 'global', projectId: null, enabled: true, definition, createdAt: 1, updatedAt: 1 };
}

type NavState = ReturnType<typeof useAutomationsNav.getState>;

async function renderList(nav: Partial<NavState> = {}) {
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
  return screen.findAllByTestId(/^automations-sidebar-row-a/);
}

beforeEach(() => {
  useSessionFilters.setState({ filterProjectIds: new Set() });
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
