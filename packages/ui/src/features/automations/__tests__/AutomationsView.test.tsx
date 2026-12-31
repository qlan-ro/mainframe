import { act, fireEvent, render as rtlRender, screen, within } from '@testing-library/react';
import { beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AutomationsView } from '../AutomationsView';
import { createFakeGateway } from '../data/__tests__/fake-gateway';
import type { AutomationsGateway } from '../data/gateway';
import { EMPTY_LIBRARY } from '../data/library-cache';
import { useIntroducedWorkers } from '../data/introduced-workers';
import { resetAutomationsNav, useAutomationsNav } from '../data/use-automations-nav';
import { useAutomationsStore } from '../data/use-automations-store';
import type { AutomationSummary } from '../contract';
import { loadDetails, loadEditor } from '../sections';

// The editor's project picker fetches through the daemon port — inert here.
const projects = vi.hoisted(() => ({ current: { projects: [] as { id: string; name: string }[], listed: false } }));
vi.mock('@/features/sessions/use-projects', () => ({ useProjects: () => projects.current }));

vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => ({}) }));

const render = () => rtlRender(<AutomationsView />, { wrapper: TooltipProvider });
const findSection = (name: string) => screen.findByTestId(`automations-section-${name}`);

const DEFINITION: AutomationSummary = {
  id: 'a1',
  name: 'Daily standup',
  scope: 'global',
  projectId: null,
  enabled: true,
  definition: { triggers: [], steps: [] },
  createdAt: 1,
  updatedAt: 1,
};

// Loading both sections can take seconds in a parallel run, which belongs to no single test.
beforeAll(() => Promise.all([loadEditor(), loadDetails()]));

const LISTED = { projects: [{ id: 'proj-1', name: 'Mainframe' }], listed: true };

beforeEach(() => {
  projects.current = LISTED;
  useIntroducedWorkers.setState({}, true);
  useAutomationsNav.setState({
    editorTarget: null,
    describeOpen: false,
    detailsAutomationId: null,
    selectedRunId: null,
  });
  useAutomationsStore.setState({
    gateway: createFakeGateway(),
    libraries: { all: { ...EMPTY_LIBRARY, definitions: [DEFINITION] } },
    catalog: [],
  });
});

it('opens the form on the first visit, and Cancel leads to a page that offers it again', async () => {
  useAutomationsStore.setState({ libraries: { all: { ...EMPTY_LIBRARY, loadedAt: 1 } } });
  const { unmount } = render();
  expect(await findSection('editor')).toBeInTheDocument();

  act(() => useAutomationsNav.getState().cancelEditor());
  expect(within(screen.getByTestId('automations-empty')).getByRole('button')).toHaveTextContent('New automation');

  // A switch to another worker and back.
  unmount();
  resetAutomationsNav();
  render();
  expect(screen.getByTestId('automations-empty')).toBeInTheDocument();
});

it('starts the first automation in the only project, however late the projects arrive', async () => {
  useAutomationsStore.setState({ libraries: { all: { ...EMPTY_LIBRARY, loadedAt: 1 } } });
  projects.current = { projects: [], listed: false };
  const { rerender } = render();
  await act(async () => {});
  projects.current = LISTED;
  rerender(<AutomationsView />);
  expect(await screen.findByTestId('automations-editor')).toBeInTheDocument();
  expect(useAutomationsStore.getState().scopeProjectId).toBe('proj-1');
});

it('asks for a pick once the scope has an automation, and "New automation" opens the editor', async () => {
  render();
  expect(screen.queryByTestId('automations-section-editor')).toBeNull();

  fireEvent.click(screen.getByTestId('automations-empty-new'));
  expect(useAutomationsNav.getState().editorTarget).toEqual({ mode: 'new' });
  expect(await findSection('editor')).toBeInTheDocument();
});

it('opening an automation replaces an open editor or describe flow with its overview', async () => {
  useAutomationsNav.setState({ editorTarget: { mode: 'new' }, describeOpen: true, selectedRunId: 'stale' });
  useAutomationsNav.getState().openDetails('a1');
  render();
  expect(await findSection('details')).toBeInTheDocument();
  expect(screen.getByTestId('automations-details-overview')).toBeInTheDocument();
});

it('says it is loading until the first answer, then offers Retry in place of the creation cards when that fails', async () => {
  const listAutomations = vi
    .fn<AutomationsGateway['listAutomations']>()
    .mockRejectedValueOnce(new Error('Daemon is down'));
  listAutomations.mockResolvedValue([DEFINITION]);
  useAutomationsStore.setState({ libraries: {}, gateway: createFakeGateway({ listAutomations }) });
  render();
  expect(screen.getByRole('status')).toHaveTextContent('Loading your automations…');

  await act(() => useAutomationsStore.getState().loadLibrary(null));
  expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t load your automations · Daemon is down');
  expect(screen.queryByTestId('automations-empty')).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByTestId('automations-empty')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).toBeNull();
});
